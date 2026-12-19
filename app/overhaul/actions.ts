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
 *
 * 남의 기기(2026-12-16, 설계 docs/tasks/2026-12-16-overhaul-foreign-device.md §6·§8-3 — 판정은 lib/overhaulSpec/owner.ts 한 곳):
 *  - 화면이 보낸 `owner`·`vendorName` 을 **그대로 믿지 않음** — prepareBlock 이 decideOwner 로 다시 판정한 값(Prepared.owner)만 씀.
 *  - 남의 기기는 ① `stockWanted` 에 안 담음(IT재고 B·J 에 한 글자도 안 씀) ② 거울에 번호조차 안 넘김(savedIds 밖) — 안내 글만 따로
 *    ③ 판(기기 목록) 후보에 안 넣음 ④ IT재고·반출 보고·자산 이력과 **대조하지 않음**(judgeOf — 번호가 우리 번호와 겹쳐도 안 섞이게).
 *  - ★ 불변식 F — 같은 날 확인은 **우리 기기 = asset_key · 남의 기기 = foreign_key** 로 따로(readSameDay). 한 열쇠로 보면 가짜 "오늘 기록이 이미 있어요"가 남.
 */
import { headers } from 'next/headers';
import { DUP_MIN_ROWS, isNoAssetIdText } from '@/lib/inventory/assetIdDup';
import type { Asset } from '@/lib/types';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { applyOverhaulStock, stockSpecFromRecord, type OverhaulStockTask } from '@/lib/overhaulSpec/apply';
import { boardAbsenceText, buildOverhaulConfirm, overhaulDiffValues, parseOverhaulOverrides, parseOverhaulSeen } from '@/lib/overhaulSpec/diff';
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
import {
  hiddenKeyOf,
  isHiddenNow,
  isOverhaulHideKind,
  makeHideNote,
  OVERHAUL_HIDE_BATCH_MAX,
  OVERHAUL_HIDE_BY_MAX,
  OVERHAUL_HIDE_KINDS,
  OVERHAUL_HIDE_WHY,
  type OverhaulHideKind,
} from '@/lib/overhaulSpec/hide';
import { addDays, existingSameDay, isOverhaulPc, judgeDevice, kstTodayOf, locationStatusOf, pickTwoLatest, shelfHints } from '@/lib/overhaulSpec/judge';
import { isForeignRecord, OVERHAUL_VENDOR_REQUIRED_TEXT } from '@/lib/overhaulSpec/owner';
import { duplicateFlags, splitOverhaulPaste } from '@/lib/overhaulSpec/paste';
import { recordFingerprint, sheetBottomDiffers } from '@/lib/overhaulSpec/mirrorPlan';
import { cleanOverhaulQuery, OVERHAUL_SEARCH_MIN } from '@/lib/overhaulSpec/search';
import { sha256Hex } from '@/lib/overhaulSpec/rawStore';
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
  OVERHAUL_NO_HIDE_COLUMN_MESSAGE,
  OVERHAUL_NO_OWNER_COLUMN_MESSAGE,
  readOverhaulActiveByForeignKeys,
  readOverhaulActiveByKeys,
  readOverhaulByIds,
  readOverhaulHideReady,
  readOverhaulIndex,
  readOverhaulLatestByKeys,
  readOverhaulRecent,
  readOverhaulRecentKeys,
  readOverhaulWorkMinutes,
  replaceOverhaulRecord,
  searchOverhaulRecords,
  readOverhaulPartsByIds,
  type OverhaulPartsViewRow,
  setOverhaulListHidden,
  setOverhaulWorkMinutes,
  voidOverhaulRecordRow,
  type NewOverhaulRecord,
  type OverhaulSearchRow,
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
  OverhaulAbsenceCode,
  OverhaulAssetMac,
  OverhaulBoardResult,
  OverhaulConfirmView,
  OverhaulDeviceFind,
  OverhaulDeviceView,
  OverhaulExisting,
  OverhaulHiddenView,
  OverhaulHideInput,
  OverhaulHideResult,
  OverhaulHideRow,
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
  OverhaulSearchDiffResult,
  OverhaulSearchResult,
  OverhaulSeenValues,
  OverhaulSheetStatus,
  OverhaulSlots,
  OverhaulStockView,
  OverhaulSummary,
  OverhaulUnhideInput,
  OverhaulVoidInput,
  OverhaulVoidResult,
  OverhaulWorkTimeInput,
  OverhaulWorkTimeResult,
  PasteBlock,
  PasteBlockView,
  StockResult,
} from '@/lib/overhaulSpec/types';
import { requireUser } from '@/lib/auth/session';
import { newRecordOf, prepareBlock, str, type Prepared } from '@/lib/overhaulSpec/prepare';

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
    // 겹친 자산번호면 넣기를 잠급니다(2026-12-19 D3) — 판·쓰기 판정이 같은 이 함수를 지나갑니다
    pcCount: stock ? ctx.inv.pcKeyCount.get(overhaulAssetKey(stock.assetId)) ?? 0 : 0,
  });
}

function stockView(a: Asset | undefined): OverhaulStockView | undefined {
  if (!a || !isOverhaulPc(a.category)) return undefined;
  // 칸 이름을 적어 옮겨 담음 — **펼치기 금지**. serialNo 는 "왜 다른지"를 보여 주려고(2026-12-18 D6) — 영업웹 창구엔 안 보냄
  return { category: a.category, model: a.model, gubun: a.gubunCode, location: a.location, specLabel: a.specLabel, serialNo: a.serialNo };
}

// serialAlts 는 DB 에 저장하지 않으므로(판정에만 씀) 원문이 손에 있는 호출자가 따로 넘깁니다.
// 안 넘기면 저장 단계가 BIOS 값 하나로만 판정해, 미리보기에서 통과한 기기가 저장에서 거절됩니다(2026-12-18 품질실).
const judgeRecordOf = (r: OverhaulSpecRow, serialAlts?: readonly string[]): JudgeRecord => ({
  overhaulDate: r.overhaul_date,
  serialRaw: r.serial_raw,
  serialAlts,
  specLabel: r.spec_label,
  assetId: r.asset_id,
  rawAssetId: r.raw_asset_id,
});

// ───────── 붙여넣기 조각 준비(미리보기·저장 공용 — 서버가 다시 나누고 다시 읽음) ─────────

/** 남의 기기라 오버홀사양 시트에 **영영 안 붙는** 기록(§8-3) — 거울 안내 한 줄 */
const FOREIGN_MIRROR_TEXT = '남의 기기라 오버홀 시트에는 안 적어요.';
/** 남의 기기는 IT재고 B·J 에도 안 씀(§8-3) — 옛 화면이 ☑·📍 를 보냈을 때만 보임 */
const FOREIGN_STOCK_TEXT = '남의 기기라 IT재고에는 안 적어요.';

/**
 * 같은 날 기록 — 우리 기기는 자산번호(asset_key), 남의 기기는 foreign_key 로 **따로** 모아 둠.
 * `allOurs` = 그 읽기에서 같이 온 **우리 기기 전체 활성 기록**(2026-12-18 — "지난 오버홀과 달라진 것" ② 묶음에 씀).
 * 예전엔 같은 날 줄만 쓰고 나머지를 버렸음 → 담아 두기만 하므로 **DB 읽기 수가 안 늘어남**(§3-3).
 */
type SameDay = { ours: Map<string, OverhaulSpecRow[]>; foreign: Map<string, OverhaulSpecRow[]>; allOurs: Map<string, OverhaulSpecRow[]> };

/**
 * 같은 기기·같은 날 기록(취소 안 된 것 — M6). 표가 없으면 null(미리보기는 됨).
 * ★ 불변식 F(§6-2) — **우리 기기는 asset_key · 남의 기기는 foreign_key 로 따로** 읽음.
 * 남의 기기도 자산번호를 가질 수 있고 그 번호가 우리 번호와 겹칠 수 있어(사용자 답 Q4), 한 열쇠 공간에서 보면
 * 서로 남의 기록을 보고 가짜 "오늘 이 기기 기록이 이미 있어요"가 남. 열쇠가 빈 남의 기기는 겹침을 안 봄(덜 막는 쪽이 안전).
 * SQL 블록 E 전 DB 면 foreign 쪽은 늘 비어 있음(그 DB 엔 남의 기기 기록이 생길 수 없음).
 */
async function readSameDay(prepared: readonly Prepared[], date: string): Promise<SameDay | null> {
  const ourKeys = prepared.filter((p) => !isForeignRecord(p)).map((p) => p.assetKey);
  const foreignKeys = prepared.filter((p) => isForeignRecord(p)).map((p) => p.foreignKey).filter((k) => k !== '');
  try {
    const [ourRows, foreignRows] = await Promise.all([
      readOverhaulActiveByKeys(ourKeys),
      foreignKeys.length ? readOverhaulActiveByForeignKeys(foreignKeys) : Promise.resolve([] as OverhaulSpecRow[]),
    ]);
    const out: SameDay = { ours: new Map(), foreign: new Map(), allOurs: new Map() };
    const put = (m: Map<string, OverhaulSpecRow[]>, key: string, r: OverhaulSpecRow) => {
      if (!key) return;
      const list = m.get(key) ?? [];
      list.push(r);
      m.set(key, list);
    };
    for (const r of ourRows) {
      put(out.allOurs, r.asset_key, r);
      if (r.overhaul_date === date) put(out.ours, r.asset_key, r);
    }
    for (const r of foreignRows) if (r.overhaul_date === date) put(out.foreign, r.foreign_key, r);
    return out;
  } catch (err) {
    if (isOverhaulStoreError(err) && err.missingTable) return null;
    throw err;
  }
}

/** 그 조각의 같은 날 기록 — 우리 기기·남의 기기를 섞지 않고 제 열쇠에서만 찾음 */
function sameDayOf(same: SameDay, p: Prepared): OverhaulSpecRow[] {
  if (isForeignRecord(p)) return p.foreignKey ? same.foreign.get(p.foreignKey) ?? [] : [];
  return p.assetKey ? same.ours.get(p.assetKey) ?? [] : [];
}

/**
 * 한 번에 붙인 것끼리 겹침 열쇠 — 우리 기기는 자산번호, **남의 기기는 foreign_key**(§6-2).
 * 번호가 우리 번호와 겹치는 남의 기기가 "같은 자산번호를 두 번 붙임"으로 잘못 걸리지 않게 가름.
 * 열쇠가 비면 겹침을 안 봄(저장 때 DB 색인이 다시 봄).
 */
function dupKeyOf(p: Prepared): string {
  if (p.problem === 'headless') return '';
  return isForeignRecord(p) ? p.foreignKey : p.assetId;
}

/**
 * 한 기기 판정 — **남의 기기는 IT재고·반출 보고·자산 이력과 대조하지 않음**(§8-3).
 * 번호·시리얼을 비워 부르므로 번호가 우리 번호와 겹쳐도 우리 기기 기준일·시리얼이 섞이지 않음
 * (judge.ts 는 안 고침. 화면은 find 가 남의 기기일 때 회색 한 줄만 보여 주고, 기록의 serial_check 는 newRecordOf 가 '' 로 둠).
 */
function judgeOf(ctx: JudgeCtx, p: Prepared, date: string): DeviceJudgement {
  if (isForeignRecord(p)) {
    return judge(ctx, { overhaulDate: date, serialRaw: '', specLabel: p.summary.specLabel, assetId: '', rawAssetId: '' }, undefined);
  }
  return judge(ctx, { overhaulDate: date, serialRaw: p.serialRaw, serialAlts: p.serialAlts, specLabel: p.summary.specLabel, assetId: p.assetId, rawAssetId: p.block.rawAssetId }, p.stock);
}

/**
 * 지난 오버홀 기록 한 줄(2026-12-18 ② 묶음) — **추가 읽기 0**(이미 읽어 둔 활성 기록에서 고름).
 * `skip` = 이번 기록 자신(판은 id, 미리보기는 같은 원문 지문). 차례는 judge.pickTwoLatest(DB 정렬에 안 기댐).
 */
/** 저장된 기록 한 줄 → ② "지난 오버홀과 달라진 것" 비교값(열쇠는 overhaulDiffValues 한 곳 — 사본 금지) */
function recordDiffValues(r: OverhaulSpecRow): Record<string, string> {
  return overhaulDiffValues({
    os: r.os ?? '',
    cpu: r.cpu ?? '',
    board: r.board ?? '',
    memory: r.memory ?? '',
    gpu: r.gpu ?? '',
    ssd: r.ssd ?? '',
    hdd: r.hdd ?? '',
    serialRaw: r.serial_raw ?? '',
    macAddress: r.mac_address ?? '',
  });
}

function prevRecordOf(rows: readonly OverhaulSpecRow[] | undefined, skip: (r: OverhaulSpecRow) => boolean): OverhaulSpecRow | null {
  if (!rows || !rows.length) return null;
  const [a, b] = pickTwoLatest(rows.map((r) => ({ overhaulDate: r.overhaul_date, createdAt: r.created_at, r })));
  const pick = a && skip(a.r) ? b : a;
  return pick ? pick.r : null;
}

/**
 * `왜 다른지 보기` 창 한 대 — 판정·글자는 **순수 diff.ts 한 곳**(buildOverhaulConfirm). 여기서는 칸을 옮겨 담기만 합니다.
 * 시트·DB 를 더 읽지 않음 — 미리보기·판이 **이미 읽은 값**만 씀(§3-3).
 */
function confirmViewOf(s: {
  assetId: string;
  stock: Asset | undefined;
  /** IT재고에서 못 찾았을 때 보여 줄 품목 */
  category: string;
  serialRaw: string;
  serialAlts: readonly string[];
  /** 기록 6조각 */
  specLabel: string;
  /** 기록 구분 */
  gubun: string;
  values: Record<string, string>;
  /** 지난 오버홀 기록 값(없으면 null) — recordDiffValues 결과 */
  prev: Record<string, string> | null;
  prevDate: string;
  j: DeviceJudgement;
}): OverhaulConfirmView {
  const stock = s.stock;
  return buildOverhaulConfirm({
    serial: s.j.serial,
    serialRaw: s.serialRaw,
    serialAlts: s.serialAlts,
    stockSerial: stock?.serialNo ?? '',
    assetId: s.assetId,
    stockSpecLabel: stock?.specLabel ?? '',
    specAfter: stockSpecFromRecord(s.specLabel) ?? '',
    stockGubun: stock?.gubunCode ?? '',
    recordGubun: s.gubun,
    values: s.values,
    prevValues: s.prev,
    prevDate: s.prevDate,
    found: !!stock,
    category: stock?.category ?? s.category,
    model: stock?.model ?? '',
    location: stock?.location ?? '',
    locationStatus: s.j.placeCheck.locationStatus,
    reshipped: s.j.reshipped,
  });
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
    const dup = duplicateFlags(prepared.map(dupKeyOf));
    const ctx = await loadJudgeCtx(inv, prepared.flatMap((p) => (p.stock ? [p.stock] : [])), today);
    const same = isSupabaseConfigured() ? await readSameDay(prepared, d.date) : null;

    const blocks: PasteBlockView[] = prepared.map((p, i) => {
      const j = judgeOf(ctx, p, d.date);
      // ② "지난 오버홀과 달라진 것" — 이미 읽은 줄에서 고름(추가 읽기 0). 이번에 붙인 그 원문 줄은 빼고 그 앞 기록
      const prevRow = prevRecordOf(same?.allOurs.get(p.assetKey), (r) => r.raw_hash !== '' && r.raw_hash === p.rawHash);
      const existing: OverhaulExisting = same ? existingSameDay(sameDayOf(same, p).map((r) => ({ rawHash: r.raw_hash })), p.rawHash) : 'none';
      return {
        index: p.block.index,
        format: p.block.format,
        assetId: p.assetId,
        // 우리 기기 / 남의 기기 — 화면 칩·회색 안내의 처음 값(서버 판정 그대로)
        owner: p.owner,
        vendorName: p.vendorName,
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
        // 남의 기기·IT재고에서 못 찾은 줄은 대조할 상대가 없어 창을 안 만듦(★ 불변식 F)
        confirm:
          isForeignRecord(p) || !p.stock
            ? undefined
            : confirmViewOf({
                assetId: p.assetId,
                stock: p.stock,
                category: p.category,
                serialRaw: p.serialRaw,
                serialAlts: p.serialAlts,
                specLabel: p.summary.specLabel,
                gubun: p.summary.gubun,
                values: overhaulDiffValues({ ...p.parts, serialRaw: p.serialRaw, macAddress: p.macAddress }),
                prev: prevRow ? recordDiffValues(prevRow) : null,
                prevDate: prevRow ? prevRow.overhaul_date ?? '' : '',
                j,
              }),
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
    const dup = duplicateFlags(prepared.map((p) => (skip.has(p.block.index) ? '' : dupKeyOf(p))));
    const ctx = await loadJudgeCtx(inv, prepared.flatMap((p) => (p.stock ? [p.stock] : [])), today);
    const same = await readSameDay(prepared, d.date);
    if (same === null) {
      return { ok: false, error: OVERHAUL_MISSING_TABLE_MESSAGE, missingTable: true };
    }
    const mirrorOn = overhaulSheetSwitches().mirror;

    const results: OverhaulSaveRow[] = [];
    const savedIds: string[] = [];
    /** 거울 'off' 기록(거울이 꺼져 있을 때 만든 것 — M14, 나중에 켜도 안 붙임) */
    const offIds = new Set<string>();
    /** 남의 기기 기록 — 시트 거울에 **영영 안 붙음**(§8-3). savedIds 에 안 담아 거울에 번호조차 안 넘김 */
    const foreignIds = new Set<string>();
    /**
     * IT재고에 쓸 기기 — spec = ☑ 사양도 바꾸기 · location = 사람이 적은 선반(빈 칸이면 위치 안 씀)
     *  · fixSerial·overrides·seen = `왜 다른지 보기` 창에서 사람이 확인한 것(2026-12-18 2차). 안 보내면 예전과 똑같이 막힘.
     */
    const stockWanted: {
      index: number;
      recordId: string;
      p: Prepared;
      spec: boolean;
      location: string;
      fixSerial: boolean;
      overrides?: string[];
      seen?: OverhaulSeenValues;
    }[] = [];
    /** 남의 기기인데 옛 화면이 ☑·📍 를 보냄 — 안 쓰고 그 줄에 쉬운 말로 알림 */
    const stockRefused: { index: number; spec: boolean; location: boolean; serial: boolean }[] = [];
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
      if (p.problem === 'no_vendor') {
        results.push({ index: idx, saved: 'failed', reason: `${OVERHAUL_VENDOR_REQUIRED_TEXT} — 남의 기기는 업체명이 있어야 저장돼요.` });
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
        results.push({
          index: idx,
          saved: 'skipped',
          reason: isForeignRecord(p)
            ? '같은 업체의 같은 기기가 한 번에 두 번 붙었어요 — 뒤 것은 저장하지 않아요.'
            : '같은 자산번호가 한 번에 두 번 붙었어요 — 뒤 것은 저장하지 않아요.',
        });
        continue;
      }
      const foreign = isForeignRecord(p);
      const j = judgeOf(ctx, p, d.date);
      const sameDay = sameDayOf(same, p);
      const sameRaw = sameDay.find((r) => r.raw_hash !== '' && r.raw_hash === p.rawHash);
      const wantSpec = edit?.specToStock === true;
      // 위치는 필수가 아님 — 적었을 때만 IT재고 J 를 씀(서버가 checkPlaceLocation·판정을 다시 봄)
      const wantLocation = str(edit?.location, OVERHAUL_FIELD_MAX.placed_location + 1);
      // 2026-12-18 2차 — 확인 창에서 켠 것만. 값(시리얼 글자)은 안 받음: apply.ts 가 그 기록 serial_raw 를 씀(D20)
      const wantFixSerial = edit?.fixSerial === true;
      const overrides = parseOverhaulOverrides(edit?.overrides);
      const seen = overrides.length || wantFixSerial ? parseOverhaulSeen(edit?.seen) : undefined;
      // 남의 기기는 IT재고 B·J·시리얼에 **안 씀**(§8-3) — 화면이 ☑·📍 를 숨기지만 서버에서도 여기서 가름
      if (foreign && (wantSpec || wantLocation !== '' || wantFixSerial)) {
        stockRefused.push({ index: idx, spec: wantSpec, location: wantLocation !== '', serial: wantFixSerial });
      }
      const wantStock = !foreign && (wantSpec || wantLocation !== '' || wantFixSerial);
      const stockOf = (recordId: string) => ({
        index: idx,
        recordId,
        p,
        spec: wantSpec,
        location: wantLocation,
        fixSerial: wantFixSerial,
        overrides: overrides.length ? overrides : undefined,
        seen,
      });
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
            // 우리 기기 / 남의 기기 — **꼭 같이 보냄**: 안 보내면 store 가 우리 기기로 보고 남의 기기 기록 바꾸기를 거절함(§9-5 가드)
            device_owner: rec.device_owner,
            vendor_name: rec.vendor_name,
            foreign_key: rec.foreign_key,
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
            // 거울: 이미 off 면 그대로, 아니면 다시 맞춤(M11 — 이어진 줄은 칸 채우기만, 원문 N 은 안 씀).
            // **남의 기기는 늘 off**(§8-3 — newRecordOf 가 정한 값이 pending 으로 되살아나지 않게)
            mirror_state: rec.mirror_state === 'off' || cur.mirror_state === 'off' ? 'off' : 'pending',
            created_by: worker,
          },
          p.block.text,
        );
        if (res.kind === 'updated') {
          results.push({ index: idx, saved: 'updated', recordId: cur.id });
          // 남의 기기는 거울에 번호조차 안 넘김(§8-3) — 아래에서 '시트에 안 적음' 안내만
          if (foreign) foreignIds.add(cur.id);
          else {
            savedIds.push(cur.id);
            if (cur.mirror_state === 'off') offIds.add(cur.id);
          }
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
        if (foreign) foreignIds.add(out.id);
        else {
          savedIds.push(out.id);
          if (!mirrorOn) offIds.add(out.id);
        }
        if (wantStock) stockWanted.push(stockOf(out.id));
      } else if (out.kind === 'duplicate' && (out.index === 'asset_day' || out.index === 'foreign_day')) {
        // 그 사이 같은 기기·같은 날 기록이 생김(다른 창) — 같은 원문인지 다시 봄(남의 기기는 foreign_key 로)
        const againMap = await readSameDay([p], d.date);
        const again = againMap ? sameDayOf(againMap, p) : [];
        const hit = again.find((r) => r.raw_hash === p.rawHash);
        if (hit) results.push({ index: idx, saved: 'already', recordId: hit.id, reason: '같은 원문이 이미 저장돼 있어요.' });
        else results.push({ index: idx, saved: 'skipped', reason: '그 사이 이 기기 오늘 기록이 다른 원문으로 저장됐어요 — 다시 읽기 후 ☑ 나중 것으로 바꾸기.' });
      } else if (out.kind === 'no_vendor_column') {
        // SQL 51번(블록 E) 전 DB — 남의 기기만 못 적음(우리 기기 저장은 그대로 됨)
        results.push({ index: idx, saved: 'failed', reason: OVERHAUL_NO_OWNER_COLUMN_MESSAGE });
      } else if (out.kind === 'invalid') {
        results.push({ index: idx, saved: 'failed', reason: out.problem ?? `저장할 수 없는 값이 있어요(${out.code}).` });
      } else {
        results.push({ index: idx, saved: 'failed', reason: '저장하지 못했어요 — 잠시 뒤 다시 해 주세요.' });
      }
    }

    // 소요시간(적은 기기만 — 거울·IT재고 전에, 앱 DB 만). 칸이 없으면(SQL 블록 B 전) 나머지도 안 부름
    await writeSaveWorkTimes(results, new Map(prepared.map((p) => [p.block.index, p.workMinutes])));

    // 남의 기기 — 오버홀사양 시트에는 영영 안 붙음(§8-3). 아래 거울에는 번호조차 안 넘겼으므로 여기서 안내만
    if (foreignIds.size) {
      for (const r of results) {
        if (r.recordId && foreignIds.has(r.recordId)) r.mirror = { state: 'off', text: FOREIGN_MIRROR_TEXT };
      }
    }
    // 남의 기기인데 옛 화면이 ☑ 사양·📍 위치를 보냈으면 — 조용히 넘기지 않고 그 줄에 알림(IT재고 쓰기 호출 0)
    for (const w of stockRefused) {
      const res = results.find((r) => r.index === w.index);
      if (!res || (res.saved !== 'new' && res.saved !== 'updated' && res.saved !== 'already')) continue;
      if (w.spec) res.stockSpec = { state: 'skipped', text: FOREIGN_STOCK_TEXT };
      if (w.location) res.stockPlace = { state: 'skipped', text: FOREIGN_STOCK_TEXT };
      if (w.serial) res.stockSerial = { state: 'skipped', text: FOREIGN_STOCK_TEXT };
    }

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
        if (foreignIds.has(r.recordId)) continue; // 남의 기기 안내는 위에서(거울에 안 넘김)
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
          if (w.fixSerial) res.stockSerial = skipped;
          continue;
        }
        tasks.push({
          key: String(w.index),
          row: w.p.stock ?? null,
          missing: w.p.find === 'found' ? undefined : w.p.find === 'not_pc' || w.p.find === 'read_failed' ? w.p.find : 'not_found',
          record: { id: rec.id, specLabel: rec.spec_label, overhaulDate: rec.overhaul_date, serialRaw: rec.serial_raw },
          judgement: judge(ctx, judgeRecordOf(rec, w.p.serialAlts), w.p.stock),
          location: w.location || undefined,
          spec: w.spec,
          // 2026-12-18 2차 — 확인 창에서 켠 것만. 값은 apply.ts 가 **기록 serial_raw** 로 씀(화면 글자 안 받음 — D20)
          serial: w.fixSerial,
          overrides: w.overrides,
          seen: w.seen,
          confirmBy: worker,
        });
      }
      const applied = await applyOverhaulStock(tasks, { stopAtMs: startedAt + FUNCTION_MAX_MS - OVERHAUL_MIN_REMAINING_MS });
      for (const o of applied.results) {
        const res = results.find((r) => String(r.index) === o.key);
        if (!res) continue;
        if (o.spec) res.stockSpec = o.spec;
        if (o.location) res.stockPlace = o.location;
        if (o.serial) res.stockSerial = o.serial;
      }
    }
    console.info(`${OVERHAUL_LOG_TAG} save`, results.length, results.filter((r) => r.saved === 'new' || r.saved === 'updated').length);
    return { ok: true, results };
  } catch (err) {
    return failFrom(err, 'save');
  }
}

// ───────── ③ 판 읽기 ─────────

/**
 * 기록 한 줄 → 화면 모양(④ 최근 기록·기록 찾기 공용 — 찾기도 같은 표에 그림).
 * 받는 칸은 OverhaulSearchRow(찾기가 읽는 좁은 칸) — OverhaulSpecRow 는 그 칸을 다 가지고 있어 그대로 넣을 수 있음.
 */
function recordView(r: OverhaulSearchRow, workMinutes: Map<string, number> | null | undefined): OverhaulRecordView {
  return {
    id: r.id,
    assetId: r.asset_id,
    // 우리 기기 / 남의 기기 — 남의 기기는 목록에서 `🏢 업체명 · 번호`·`시트 안 씀`(§9-2)
    owner: r.device_owner,
    vendorName: r.vendor_name,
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
 * ③ 기기 목록에서 치워 둔 칩 빼기(2026-12-16 — 설계 docs/tasks/2026-12-16-overhaul-list-dismiss.md §3).
 * 쪽지가 있어도 **까닭 지문이 지금 값과 다르면 무시**(R3 — 사양이 또 바뀜·위치 상태가 바뀜·확인 이유가 늘어남 → 다시 뜸).
 * 판정(j)·IT재고 값만 보고 계산 — 시트·DB 를 더 읽지 않음.
 */
function hideStateOf(rec: OverhaulSpecRow, j: DeviceJudgement, stockSpecLabel: string): {
  lists: DeviceJudgement['lists'];
  hidden: OverhaulHiddenView[];
  keys: Partial<Record<OverhaulHideKind, string>>;
} {
  const src = {
    locationStatus: j.placeCheck.locationStatus,
    specLabel: rec.spec_label,
    stockSpecLabel,
    checkReasons: j.checkReasons,
  };
  const notes = rec.list_hidden ?? {};
  const lists = { ...j.lists };
  const hidden: OverhaulHiddenView[] = [];
  const keys: Partial<Record<OverhaulHideKind, string>> = {};
  for (const kind of OVERHAUL_HIDE_KINDS) {
    const nowKey = hiddenKeyOf(kind, src);
    keys[kind] = nowKey;
    if (!lists[kind] || !isHiddenNow(notes[kind], nowKey)) continue;
    const note = notes[kind] as NonNullable<(typeof notes)[typeof kind]>;
    lists[kind] = false;
    hidden.push({ kind, at: note.at, by: note.by ?? '', why: note.why ?? '' });
  }
  return { lists, hidden, keys };
}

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

    // 판 대상 기기: 재고 쪽(임대중·판매·폐기 아님) 노트북·데스크탑 + 최근 n일에 기록이 있는 기기
    const sinceYmd = addDays(today, -RECENT_DAYS);
    const [recent, recentKeys] = await Promise.all([
      readOverhaulRecent({ limit: RECENT_LIMIT, sinceYmd }), // 화면 '최근 기록' 표용(100건 그대로)
      readOverhaulRecentKeys(sinceYmd), // 판 후보용 — asset_key 한 칸, 페이지로 끝까지(2026-12-19)
    ]);
    const candidates = new Map<string, Asset>();
    for (const [key, a] of inv.pcByKey) {
      if (OUT_OF_STOCK.has(locationStatusOf(a))) continue;
      candidates.set(key, a);
    }
    // 임대 중인 기기는 위 루프에서 빠지므로 **여기가 유일한 입구**입니다 — 예전엔 화면 표와 같은 100건 창을 써서
    // 더 새 기록이 쌓이면 조용히 사라졌습니다(2026-12-19 P1672). 남의 기기는 readOverhaulRecentKeys 가 DB 에서 거릅니다(불변식 F).
    for (const key of recentKeys) {
      const a = inv.pcByKey.get(key);
      if (a) candidates.set(key, a);
    }
    // 2026-12-18 2차 — 읽기는 **예전과 같은 한 번**(readOverhaulLatestByKeys 가 속으로 부르던 함수를 바로 부름).
    // 줄을 버리지 않고 기기마다 모아 두었다가 [가장 최근, 그 앞] 둘을 뽑음(② "지난 오버홀과 달라진 것" 비교용 — 추가 읽기 0).
    const byKey = new Map<string, OverhaulSpecRow[]>();
    for (const r of await readOverhaulActiveByKeys([...candidates.keys()])) {
      const list = byKey.get(r.asset_key);
      if (list) list.push(r);
      else byKey.set(r.asset_key, [r]);
    }
    const withRecord = [...byKey.entries()].flatMap(([key, rows]) => {
      const a = candidates.get(key);
      if (!a) return [];
      const [first, second] = pickTwoLatest(rows.map((r) => ({ overhaulDate: r.overhaul_date, createdAt: r.created_at, r })));
      return first ? [{ key, rec: first.r, prev: second ? second.r : null, a }] : [];
    });
    const ctx = await loadJudgeCtx(inv, withRecord.map((x) => x.a), today);
    const sheetRows = sheet?.ok ? sheet.rows : [];
    const showBottom = sheet?.ok === true && sw.mirror; // 거울 전환기에만(IT재고 O~Y 가 시트 맨 아래 줄을 봄 — M12)

    const devices: OverhaulDeviceView[] = [];
    let waiting = 0;
    let hiddenCount = 0;
    for (const { key, rec, prev, a } of withRecord) {
      if (!isOverhaulPc(a.category)) continue;
      const j = judge(ctx, judgeRecordOf(rec), a);
      if (j.lists.waiting) waiting += 1;
      // 치워 둔 칩 빼기(2026-12-16) — 까닭 지문이 지금 값과 같을 때만(까닭이 달라지면 저절로 다시 뜸 — 설계 R3)
      const hide = hideStateOf(rec, j, a.specLabel);
      const lists = hide.lists;
      hiddenCount += hide.hidden.length;
      // 치운 줄도 목록에 남김(숨긴 것 칩에서 '다시 보이기' 를 하려면 화면이 그 줄을 알아야 함)
      if (!lists.place && !lists.specDiff && !lists.check && !lists.rentedLater && !hide.hidden.length) continue;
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
        lists,
        checkReasons: j.checkReasons,
        dupAsset: j.dupAsset,
        updatedAt: rec.updated_at,
        hidden: hide.hidden,
        hideKeys: hide.keys,
        sheetBottomDiffers:
          showBottom &&
          sheetBottomDiffers(sheetRows, lines, key, rec.sheet_fingerprint ?? recordFingerprint({ assetId: rec.asset_id, overhaulDate: rec.overhaul_date, rawHash: rec.raw_hash }, sha256Hex)),
        shelfHints: j.lists.place ? shelfHints(inv.assets, a.category, a.gubunCode, OVERHAUL_SHELF_HINT_COUNT) : [],
        // 2026-12-18 2차 — `왜 다른지 보기` 창이 쓰는 한 대(§3-3 — **이미 읽은 값으로** 같이 내려보냄, 추가 읽기 0)
        confirm: confirmViewOf({
          assetId: a.assetId,
          stock: a,
          category: a.category,
          serialRaw: rec.serial_raw,
          serialAlts: [],
          specLabel: rec.spec_label,
          gubun: rec.gubun,
          values: recordDiffValues(rec),
          prev: prev ? recordDiffValues(prev) : null,
          prevDate: prev ? prev.overhaul_date ?? '' : '',
          j,
        }),
      });
    }
    const mirrorPending = await countOverhaulMirrorPending();
    // 줄 치우기 칸(SQL 56번) — 없으면 화면이 치우기 단추 자리에 안내만. 못 읽으면 'ready' 로 두고 누를 때 서버가 다시 알려 줌
    let hideColumn: 'ready' | 'no_column' = 'ready';
    try {
      if (!(await readOverhaulHideReady())) hideColumn = 'no_column';
    } catch {
      hideColumn = 'ready';
    }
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
      hidden: hiddenCount,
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
      hideColumn,
    };
  } catch (err) {
    return failFrom(err, 'board');
  }
}

// ───────── ④ 기록 찾기(자산번호·업체명·시리얼) ─────────

const searchFail = (code: string, message: string): OverhaulSearchResult => ({ ok: false, code, message, rows: [], capped: false });

/**
 * 기록 찾기(2026-12-17 사용자 "오버홀기록에서 업체명이나 자산번호 등으로 검색해서 기록볼수있게") — **전 기간**(최근 기록 60일·100건과 별개 길).
 * 읽기만: 앱 DB 한 번(+ 소요시간 한 번) — 구글시트·IT재고는 안 읽음. revalidatePath 없음.
 * 업체명은 **남의 기기(고객사 소유 PC) 업체명**뿐(IT재고 거래처 이름은 아직 안 붙임 — 사용자 답 2026-12-17).
 * 남의 기기도 같이 나오므로(불변식 F — store.searchOverhaulRecords 머리 주석) 이 결과는 **화면에 보여 주기 전용**.
 */
export async function searchOverhaulRecordsAction(q: string): Promise<OverhaulSearchResult> {
  await requireUser();
  const g = await guard();
  if (g) return searchFail('guard', g);
  const clean = cleanOverhaulQuery(q);
  // 두 글자 미만이면 DB 를 안 읽음(아무것도 안 적었으면 조용히 빈 결과 — 화면이 최근 기록으로 돌아감)
  if (!clean.ok) {
    return clean.reason === 'short'
      ? searchFail('short', `${OVERHAUL_SEARCH_MIN}글자 이상 적어 주세요.`)
      : { ok: true, code: 'ok', message: '', rows: [], capped: false };
  }
  const startedAt = Date.now();
  try {
    if (!isSupabaseConfigured()) return searchFail('no_config', 'Supabase 설정이 없어요 — 관리자에게 알려 주세요.');
    const found = await searchOverhaulRecords({ q: clean.q });
    // 소요시간(칸이 없거나 못 읽으면 '-' 로만 — 찾은 줄은 그대로 보여 줌)
    let workMinutes: Map<string, number> | null | undefined;
    try {
      workMinutes = await readOverhaulWorkMinutes(found.rows.map((r) => r.id));
    } catch {
      workMinutes = undefined;
    }
    // 로그에 찾는 글자·업체명·자산번호는 넣지 않음(건수·ms 만)
    console.info(`${OVERHAUL_LOG_TAG} search`, found.rows.length, found.capped ? 'capped' : '', `${Date.now() - startedAt}ms`);
    return { ok: true, code: 'ok', message: '', rows: found.rows.map((r) => recordView(r, workMinutes)), capped: found.capped };
  } catch (err) {
    const res = failFrom(err, 'search');
    const code = 'missingTable' in res ? 'missing_table' : isOverhaulStoreError(err) ? err.code : 'failed';
    return searchFail(code, res.error);
  }
}

/**
 * 📋 사양 표 보기(2026-12-19) — 화면에 보인 기록의 부품 칸(CPU·RAM·SSD…)만. 읽기만(앱 DB 한 번), 원문 없음, revalidatePath 없음.
 * 화면에 보여 주기 전용(불변식 F — id 로 읽음). 칩을 켤 때·🔄·찾는 글자가 바뀔 때만 부름.
 */
export async function getOverhaulPartsAction(ids: string[]): Promise<{ ok: boolean; message: string; rows: OverhaulPartsViewRow[] }> {
  await requireUser();
  const g = await guard();
  if (g) return { ok: false, message: g, rows: [] };
  const clean = Array.from(new Set((Array.isArray(ids) ? ids : []).map((x) => parseUuid(x)).filter((x): x is string => !!x))).slice(0, 100);
  if (!clean.length) return { ok: true, message: '', rows: [] };
  try {
    if (!isSupabaseConfigured()) return { ok: false, message: 'Supabase 설정이 없어요 — 관리자에게 알려 주세요.', rows: [] };
    return { ok: true, message: '', rows: await readOverhaulPartsByIds(clean) };
  } catch (err) {
    const res = failFrom(err, 'parts');
    return { ok: false, message: res.error, rows: [] };
  }
}

/**
 * "왜 기기 목록(칩)에 안 떠요?" — 판 만들기(loadOverhaulBoard)의 거르는 차례를 그대로 되짚습니다(설계 2026-12-19 §3-1).
 * 글자는 **순수 diff.boardAbsenceText 한 곳** — 여기서는 어느 코드인지만 고릅니다. 시트·DB 를 더 읽지 않음(이미 읽은 값만).
 */
function absenceOf(find: OverhaulDeviceFind, stock: Asset | undefined, rec: OverhaulSpecRow, j: DeviceJudgement, today: string): OverhaulAbsenceCode {
  if (find === 'not_pc') return 'not_pc';
  if (!stock) return 'not_in_stock';
  if (j.dupAsset) return 'dup_asset';
  // 판 후보 두 입구 = ① 재고 쪽(임대중·판매·폐기 아님) ② 최근 RECENT_DAYS 안에 기록이 있는 기기
  //   (날짜가 없는 기록은 readOverhaulRecentKeys 의 .gte 가 빼므로 창 밖으로 봄)
  const inWindow = !!rec.overhaul_date && rec.overhaul_date >= addDays(today, -RECENT_DAYS);
  if (OUT_OF_STOCK.has(locationStatusOf(stock)) && !inWindow) return 'old_window';
  const hide = hideStateOf(rec, j, stock.specLabel);
  if (hide.hidden.length) return 'hidden';
  const l = hide.lists;
  // rentedLater(참고만)는 칩이 아니라 접힌 목록이라 '떠 있음'으로 안 셈 — 사람이 거기서 할 수 있는 일이 없음
  return l.place || l.specDiff || l.check ? 'listed' : 'nothing';
}

/**
 * `🔎 기록 찾기` 줄 [왜 다른지 보기](2026-12-19 W-B — 설계 §2-1) — **읽기만**(구글시트 listAllAssets 1회 + Supabase 몇 번, 쓰기 0).
 * 목록(searchOverhaulRecordsAction)은 IT재고를 안 읽는 약속 그대로 — 이 액션은 사람이 단추를 누를 때만 돕니다.
 *
 * ★ 불변식 F — 받는 것은 **기록 줄 id** 입니다(자산번호가 아님, D7·§2-3).
 *   찾기 결과에는 남의 기기가 **일부러** 섞여 있고 남의 기기도 자산번호를 가집니다. 번호로 받으면
 *   "남의 줄을 눌렀는데 우리 기기 최신 기록이 잡혀 우리 기기가 바뀌는" 사고가 납니다. 그래서 id 로 받아
 *   ① 그 줄을 직접 읽어 남의 기기면 거절하고 ② 그 줄이 그 기기 **가장 새 활성 기록**인지까지 봅니다(D11).
 * 판정 재료(IT재고·반출 보고·자산 이력·지난 기록)는 판과 **똑같이** 모읍니다(D12) — 미리 보기와 쓰기가 같은 판정이어야
 * "맞아요, 넣어요"가 뜻을 가집니다.
 */
export async function getOverhaulSearchDiff(input: { recordId: string }): Promise<OverhaulSearchDiffResult> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  const recordId = parseUuid(input?.recordId);
  if (!recordId) return fail('기록을 고르지 못했어요 — 🔄 다시 읽기를 눌러 주세요.');
  const startedAt = Date.now();
  let code = 'ok';
  try {
    if (!isSupabaseConfigured()) {
      code = 'no_config';
      return fail('Supabase 설정이 없어요 — 관리자에게 알려 주세요.');
    }
    const [rec] = await readOverhaulByIds([recordId]);
    if (!rec) {
      code = 'not_found';
      return fail('그 기록을 찾지 못했어요 — 🔄 다시 읽기를 눌러 주세요.');
    }
    // ★ 세 겹 막기 ⓑ(D8) — 화면도 남의 기기 줄에는 단추를 안 그리지만, 화면 말을 안 믿고 여기서 다시 봅니다
    if (isForeignRecord(rec)) {
      code = 'foreign';
      return fail(boardAbsenceText('foreign'));
    }
    if (rec.voided_at) {
      code = 'voided';
      return fail('취소된 기록이에요 — IT재고에는 넣지 않아요.');
    }
    const assetId = String(rec.asset_id ?? '').trim();
    if (!assetId) {
      code = 'no_asset';
      return fail('그 기록에는 자산번호가 없어요 — 번호를 적어 다시 저장해 주세요.');
    }

    const inv = await readOverhaulInventory();
    const f = findOverhaulDevice(inv, assetId);
    if (f.find === 'read_failed') {
      code = 'read_failed';
      return fail('IT재고 탭을 못 읽었어요 — 1분쯤 뒤 다시 눌러 주세요.');
    }

    // 가장 새 기록인가(D11) + ② 지난 오버홀 비교 — 둘 다 **이미 있는 oursOnly 읽기 하나**로(새 asset_key 읽기를 만들지 않음)
    const key = String(rec.asset_key ?? '') || overhaulAssetKey(assetId);
    const rows = key ? await readOverhaulActiveByKeys([key]) : [];
    const [first, second] = pickTwoLatest(rows.map((r) => ({ overhaulDate: r.overhaul_date, createdAt: r.created_at, r })));
    if (first && first.r.id !== recordId) {
      code = 'not_latest';
      return fail(boardAbsenceText('not_latest', { date: first.r.overhaul_date }));
    }
    const prev = second ? second.r : null;

    const today = kstTodayOf(startedAt);
    const ctx = await loadJudgeCtx(inv, f.asset ? [f.asset] : [], today);
    const j = judge(ctx, judgeRecordOf(rec), f.asset);
    const confirm = confirmViewOf({
      assetId,
      stock: f.asset,
      category: rec.category,
      serialRaw: rec.serial_raw,
      // 원문을 안 읽으므로 다른 자리 번호는 모름(판 목록과 같음) — 판정은 저장된 serial_raw 하나로
      serialAlts: [],
      specLabel: rec.spec_label,
      gubun: rec.gubun,
      values: recordDiffValues(rec),
      prev: prev ? recordDiffValues(prev) : null,
      prevDate: prev ? prev.overhaul_date ?? '' : '',
      j,
    });
    const absent = absenceOf(f.find, f.asset, rec, j, today);
    return { ok: true, row: { ...confirm, recordId }, absent: { code: absent, text: boardAbsenceText(absent) } };
  } catch (err) {
    const res = failFrom(err, 'search-diff');
    code = isOverhaulStoreError(err) ? err.code : 'failed';
    return res;
  } finally {
    // 자산번호·시리얼·업체명은 로그에 넣지 않음(code·ms 만)
    console.info(`${OVERHAUL_LOG_TAG} search-diff`, code, `${Date.now() - startedAt}ms`);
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
  const user = await requireUser();
  const startedAt = Date.now();
  const g = await guard();
  if (g) return fail(g);
  try {
    // 자산 이력 메모 꼬리에 들어갈 이름(D12) — 로그인 이름이 있으면 그것, 없으면 화면이 넘긴 이름
    const by = str(user?.name ?? '', OVERHAUL_FIELD_MAX.worker) || str(input?.by, OVERHAUL_FIELD_MAX.worker);
    const list = (Array.isArray(input?.devices) ? input.devices : [])
      .map((d) => {
        // 2026-12-18 2차 — 막이 뚫기·시리얼 고치기는 확인 창에서 켠 것만. 값(시리얼 글자)은 안 받음: apply.ts 가 기록 serial_raw 를 씀(D20)
        const overrides = parseOverhaulOverrides(d?.overrides);
        const fixSerial = d?.fixSerial === true;
        return {
          assetId: str(d?.assetId, OVERHAUL_FIELD_MAX.asset_id),
          location: str(d?.location, 60),
          spec: d?.spec === true,
          fixSerial,
          overrides: overrides.length ? overrides : undefined,
          seen: overrides.length || fixSerial ? parseOverhaulSeen(d?.seen) : undefined,
          // 2026-12-19 W-B — `🔎 기록 찾기` 줄에서 왔을 때만(판 세 목록은 안 보냄 → 아래 확인을 건너뜀 = 예전 그대로)
          recordId: parseUuid(d?.recordId) ?? '',
        };
      })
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
    const asked = devices.slice(0, OVERHAUL_STOCK_MAX_DEVICES);

    const today = kstTodayOf(startedAt);
    const inv = await readOverhaulInventory();
    // 2026-12-19 D3 — 같은 자산번호가 노트북·데스크탑 탭에 두 줄이면 **어느 줄에 쓸지 앱이 못 고릅니다**.
    // 화면도 잠그지만(judge.dupAsset) 서버가 다시 거릅니다(화면 말을 안 믿는 관례).
    const isDup = (id: string) =>
      (inv.pcKeyCount.get(overhaulAssetKey(id)) ?? 0) >= DUP_MIN_ROWS && !isNoAssetIdText(id);
    const dupped = asked.filter((d) => isDup(d.assetId));
    const work = asked.filter((d) => !isDup(d.assetId));
    const latest = await readOverhaulLatestByKeys(work.map((d) => overhaulAssetKey(d.assetId)));
    // 2026-12-19 W-B(D11) — `🔎 기록 찾기` 줄에서 온 요청은 그 기록이 **지금도 가장 새 활성 기록**일 때만.
    // 이 함수는 늘 최신 기록의 사양을 쓰므로, 옛 줄에서 누르면 화면이 보여 준 값과 들어가는 값이 조용히 어긋납니다.
    // recordId 를 안 보낸 기존 호출자(판 세 목록·묶음)는 이 거르기를 지나갑니다 — 예전과 글자까지 같음.
    const stale: { assetId: string; spec: boolean; fixSerial: boolean; text: string }[] = [];
    const todo = work.filter((d) => {
      if (!d.recordId) return true;
      const rec = latest.get(overhaulAssetKey(d.assetId));
      if (rec && rec.id === d.recordId) return true;
      stale.push({ assetId: d.assetId, spec: d.spec, fixSerial: d.fixSerial, text: boardAbsenceText('not_latest', { date: rec?.overhaul_date ?? '' }) });
      return false;
    });
    const found = todo.map((d) => ({ d, f: findOverhaulDevice(inv, d.assetId) }));
    const ctx = await loadJudgeCtx(inv, found.flatMap((x) => (x.f.asset ? [x.f.asset] : [])), today);

    const tasks: OverhaulStockTask[] = found.map(({ d, f }) => {
      const rec = latest.get(overhaulAssetKey(d.assetId)) ?? null;
      return {
        key: d.assetId,
        row: f.asset ?? null,
        missing: f.find === 'found' ? undefined : f.find === 'not_pc' || f.find === 'read_failed' ? f.find : 'not_found',
        record: rec ? { id: rec.id, specLabel: rec.spec_label, overhaulDate: rec.overhaul_date, serialRaw: rec.serial_raw } : null,
        judgement: rec ? judge(ctx, judgeRecordOf(rec), f.asset) : null,
        location: d.location || undefined, // 빈 위치 = 위치는 안 씀(사양 ☑ 만 가능)
        spec: d.spec,
        // 2026-12-18 2차 — 확인 창에서 켠 것만(서버가 화면 말을 안 믿고 seen 이 방금 읽은 값과 글자가 같을 때만 뚫림)
        serial: d.fixSerial,
        overrides: d.overrides,
        seen: d.seen,
        confirmBy: by,
      };
    });
    const applied = await applyOverhaulStock(tasks, { stopAtMs: startedAt + FUNCTION_MAX_MS - OVERHAUL_MIN_REMAINING_MS });
    const stoppedRes: StockResult = { state: 'stopped', text: `한 번에 ${OVERHAUL_STOCK_MAX_DEVICES}대까지예요 — 남은 기기는 다시 눌러 주세요.` };
    const dupRes: StockResult = { state: 'skipped', text: '자산번호가 겹쳐 어느 줄인지 몰라요 — 🔢 자산번호 바꾸기로 먼저 정리해 주세요.' };
    const results = [
      ...applied.results.map((o) => ({
        assetId: o.key,
        location: o.location ?? { state: 'skipped' as const, text: '위치를 안 적었어요.' },
        ...(o.spec ? { spec: o.spec } : {}),
        ...(o.serial ? { serial: o.serial } : {}),
      })),
      ...dupped.map((d) => ({
        assetId: d.assetId,
        location: dupRes,
        ...(d.spec ? { spec: dupRes } : {}),
        ...(d.fixSerial ? { serial: dupRes } : {}),
      })),
      ...stale.map((d) => {
        const res: StockResult = { state: 'skipped', text: d.text };
        return {
          assetId: d.assetId,
          location: res,
          ...(d.spec ? { spec: res } : {}),
          ...(d.fixSerial ? { serial: res } : {}),
        };
      }),
      ...over.map((d) => ({
        assetId: d.assetId,
        location: stoppedRes,
        ...(d.spec ? { spec: stoppedRes } : {}),
        ...(d.fixSerial ? { serial: stoppedRes } : {}),
      })),
    ];
    return { ok: true, results, stopped: applied.stopped + over.length };
  } catch (err) {
    return failFrom(err, 'place');
  }
}

// ───────── ⑤ 거울 다시·기록 취소 ─────────

/**
 * 고른 기록에서 **남의 기기를 뺌**(§8-3 — store 의 readOverhaulMirrorTodo 도 우리 기기만 보지만, 여기서 한 번 더 걸러 쉬운 말로 알림).
 * id 로만 읽음(불변식 F — 자산번호로 남의 기기를 찾지 않음). 읽기가 실패하면 고른 그대로(막지 않음 — 거울이 다시 거름).
 */
async function withoutForeignIds(ids: string[]): Promise<string[]> {
  try {
    const foreign = new Set((await readOverhaulByIds(ids)).filter(isForeignRecord).map((r) => r.id));
    return ids.filter((id) => !foreign.has(id));
  } catch {
    return ids;
  }
}

/** 🔁 다시 적기 — 못 적은 기록(pending·error·5분 넘은 writing·conflict). ids 를 주면 그 기록만(남의 기기는 뺌) */
export async function retryOverhaulMirror(input: OverhaulRetryMirrorInput): Promise<OverhaulRetryMirrorResult | MissingTable> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  try {
    let ids = Array.isArray(input?.ids) ? input.ids.map(parseUuid).filter((v): v is string => v !== null).slice(0, 200) : undefined;
    if (ids && ids.length) {
      const kept = await withoutForeignIds(ids);
      if (!kept.length) return fail(FOREIGN_MIRROR_TEXT);
      ids = kept;
    }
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

// ───────── ⑦ 기기 목록 줄 치우기·되돌리기(2026-12-16 — 설계 docs/tasks/2026-12-16-overhaul-list-dismiss.md) ─────────
//
// **목록에서만 숨김** — 오버홀 기록 값은 한 칸도 안 바뀌고 구글시트·IT재고·영업웹·카톡에 **한 글자도 안 씀**.
// 기록을 없애는 [취소](voidOverhaulRecord)와는 전혀 다른 뜻이라 서로 부르지 않습니다.

/** 줄 하나 결과를 화면 말로(값 없음) */
const HIDE_TEXT: Record<Exclude<OverhaulHideRow['state'], 'ok'>, string> = {
  conflict: '그 사이 이 기록이 바뀌었어요 — 🔄 다시 읽기를 눌러 주세요.',
  not_found: '기록을 찾지 못했어요 — 🔄 다시 읽기를 눌러 주세요.',
  foreign: '남의 기기 줄은 이 목록에 없어요.',
  failed: '치우지 못했어요 — 🔄 다시 읽기를 눌러 주세요.',
};

/** 적는 사람 — 로그인 이름이 있으면 그것, 없으면 화면이 넘긴 이름('' 도 됨) */
function hideBy(user: { name?: string } | null, given: unknown): string {
  return str(user?.name ?? '', OVERHAUL_HIDE_BY_MAX) || str(given, OVERHAUL_HIDE_BY_MAX);
}

/** 화면이 보낸 줄 하나(믿지 않고 다시 본 값) */
type HideRowInput = { id: string; updatedAt: string; key: string; kind: unknown };

/** 화면이 보낸 줄 다듬기 — uuid 꼴·updated_at 있는 것만, 같은 기록은 한 번, 한 번에 OVERHAUL_HIDE_BATCH_MAX 줄까지 */
function hideRowsOf(list: unknown): { rows: HideRowInput[]; stopped: number } {
  const out: HideRowInput[] = [];
  const seen = new Set<string>();
  let stopped = 0;
  for (const one of Array.isArray(list) ? list : []) {
    const o = (one ?? {}) as { recordId?: unknown; updatedAt?: unknown; key?: unknown; kind?: unknown };
    const id = parseUuid(o.recordId);
    const updatedAt = typeof o.updatedAt === 'string' ? o.updatedAt : '';
    if (!id || !updatedAt || seen.has(id)) continue;
    seen.add(id);
    if (out.length >= OVERHAUL_HIDE_BATCH_MAX) {
      stopped += 1;
      continue;
    }
    out.push({ id, updatedAt, key: typeof o.key === 'string' ? o.key : '', kind: o.kind });
  }
  return { rows: out, stopped };
}

/** store 결과 → 화면 줄 결과(치우기면 방금 붙은 쪽지도 같이 — 화면이 다시 읽지 않아도 되게) */
function hideRowResult(
  recordId: string,
  kind: OverhaulHideKind,
  res: Awaited<ReturnType<typeof setOverhaulListHidden>>,
  note?: OverhaulHiddenView,
): OverhaulHideRow {
  if (res.kind === 'ok') return { recordId, kind, state: 'ok', updatedAt: res.updatedAt, ...(note ? { note } : {}) };
  if (res.kind === 'conflict' || res.kind === 'not_found' || res.kind === 'foreign') {
    return { recordId, kind, state: res.kind, text: HIDE_TEXT[res.kind] };
  }
  return { recordId, kind, state: 'failed', text: HIDE_TEXT.failed };
}

/**
 * 고른 줄을 그 칩에서 치움(숨김). 까닭은 칩마다 저절로 붙고(사용자 결정 — 안 적어도 바로 치워짐),
 * 치울 때 본 상태 지문을 같이 적어 둠 → **까닭이 달라지면 저절로 다시 뜸**(설계 R3).
 * 지문은 화면이 본 값을 그대로 받음 — 낡은 지문이면 다음 읽기에서 그 줄이 **다시 보일 뿐**이라 덜 숨기는 쪽으로 안전합니다.
 */
export async function hideOverhaulDevices(input: OverhaulHideInput): Promise<OverhaulHideResult | MissingTable> {
  const user = await requireUser();
  const g = await guard();
  if (g) return fail(g);
  try {
    if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요 — 관리자에게 알려 주세요.');
    const kind = isOverhaulHideKind(input?.kind) ? input.kind : null;
    if (!kind) return fail('치울 목록을 못 알아봤어요 — 🔄 다시 읽기를 눌러 주세요.');
    const { rows, stopped } = hideRowsOf(input?.rows);
    if (!rows.length) return fail('치울 줄을 골라 주세요.');
    const by = hideBy(user, input?.by);
    const at = new Date().toISOString();

    const results: OverhaulHideRow[] = [];
    for (const r of rows) {
      const note = makeHideNote({ at, by, why: OVERHAUL_HIDE_WHY[kind], key: r.key });
      const res = await setOverhaulListHidden({ id: r.id, kind, note, expectUpdatedAt: r.updatedAt });
      if (res.kind === 'no_column') return { ok: false, error: OVERHAUL_NO_HIDE_COLUMN_MESSAGE, noColumn: true };
      results.push(hideRowResult(r.id, kind, res, { kind, at: note.at, by: note.by ?? '', why: note.why ?? '' }));
    }
    console.info(`${OVERHAUL_LOG_TAG} hide`, kind, results.filter((x) => x.state === 'ok').length, results.length);
    return { ok: true, results, done: results.filter((x) => x.state === 'ok').length, stopped };
  } catch (err) {
    return failFrom(err, 'hide');
  }
}

/** `다시 보이기` — 그 칩 쪽지만 지움(설계 R5). 치운 직후 `되돌리기`도 같은 길 */
export async function unhideOverhaulDevices(input: OverhaulUnhideInput): Promise<OverhaulHideResult | MissingTable> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  try {
    if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요 — 관리자에게 알려 주세요.');
    const { rows, stopped } = hideRowsOf(input?.rows);
    if (!rows.length) return fail('되돌릴 줄을 골라 주세요.');

    const results: OverhaulHideRow[] = [];
    for (const r of rows) {
      const kind = isOverhaulHideKind(r.kind) ? r.kind : null;
      if (!kind) {
        results.push({ recordId: r.id, kind: OVERHAUL_HIDE_KINDS[0], state: 'failed', text: HIDE_TEXT.failed });
        continue;
      }
      const res = await setOverhaulListHidden({ id: r.id, kind, note: null, expectUpdatedAt: r.updatedAt });
      if (res.kind === 'no_column') return { ok: false, error: OVERHAUL_NO_HIDE_COLUMN_MESSAGE, noColumn: true };
      results.push(hideRowResult(r.id, kind, res));
    }
    console.info(`${OVERHAUL_LOG_TAG} unhide`, results.filter((x) => x.state === 'ok').length, results.length);
    return { ok: true, results, done: results.filter((x) => x.state === 'ok').length, stopped };
  } catch (err) {
    return failFrom(err, 'unhide');
  }
}

// ───────── ⑧ IT 재고 자산 상세에서 MAC 보기 ─────────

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
