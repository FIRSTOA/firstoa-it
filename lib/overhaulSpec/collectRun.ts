import 'server-only';
/**
 * CMD 올리기 창구의 "일" 한 길(설계 docs/tasks/2026-12-15-overhaul-collect.md §2-3 + 2026-12-18-overhaul-auto-collect.md §6).
 *   ① 받은 원문함에 **먼저** 담음(뒤 단계가 실패해도 원문을 안 잃음 — 오버홀 PC 에는 파일이 없음)
 *   ② 기록 만들기 — IT재고 listAllAssets **1회(읽기만)** → 조각마다 prepareBlock → judgeDevice(빈 반출·이력) → 같은 날 확인 → createOverhaulRecords
 *   ③ **자동 처리(④단계 — config OVERHAUL_COLLECT_AUTO_STOCK)** — 기록이 된 기기를 IT재고 **사양(B) 한 칸**에 바로 넣음. 위치(J)는 **절대 안 씀**.
 *   ④ 받은 원문함 줄 갱신(기록됨 / 손볼 것 + 이유 코드)
 *
 * ── ④단계 규칙(설계 §2·§4·§5·§6·§11) ──
 *   · **쓰는 길은 apply.ts applyOverhaulStock 한 길뿐**(T1) — 이 파일에서 시트를 직접 쓰지 않음(updateAssetInSheet·sheets.ts import 없음).
 *     `location` 을 task 에 **안 넘김**(코드로 고정) → 위치는 못 바뀜. 거울(sheetMirror)·카톡·네이버는 여전히 import 하지 않음.
 *   · 스위치 OVERHAUL_COLLECT_AUTO_STOCK=false 면 아래 모든 자동 단계(MAC 읽기·같은 날 바꾸기·시트 쓰기)를 **안 돎** → ① 단계(예전)와 글자까지 같음.
 *   · 자동으로 넣을 조건(autoRules.decideAuto): 남의 기기 아님 · **IT재고 5탭을 다 읽음** · 번호가 노트북·데스크탑 탭에 **딱 한 줄**이고 다른 탭에 없음 ·
 *     MAC 이 다른 번호·여러 기기를 가리키지 않음 · 시리얼이 다르지 않음. 그다음 apply.ts 가 판매·폐기·다시 나감(reshipped)을 한 번 더 막음.
 *   · 막힌 것은 기록은 만들어 두고 받은 원문함 줄을 'new' + 이유 코드로 남김(= 보류 목록). 사람이 화면에서 [이 번호로 저장]으로 풂(resolveOverhaulInboxRow).
 *   · 한 요청 OVERHAUL_COLLECT_AUTO_MAX(6)대 · 시간 벽 · **429 면 멈추고 재시도 0**(apply.ts 규칙 그대로).
 *   · 같은 날 같은 기기가 다른 글로 또 올라오면(자동 켜짐일 때만) **앞 기록을 '취소'로 남기고 새 기록** — 취소 이유에 바뀐 칸 이름(값 아님), 작업자·POWER·케이스·소요시간·적어 둔 위치는 이어받음.
 *   · ★ 불변식 F: 자산번호·MAC 으로 좁히는 읽기는 전부 store.ts oursOnly 를 거침. **남의 기기는 자동 경로에 안 들어감**(기록만).
 *
 * **사람이 치운(void) 줄은 같은 글이 다시 올라와도 안 받습니다**(2026-12-17 사용자 "받은 사양중 지운건 다시 표시안되게 해주고") —
 *   되살리지 않고(collectStore.insertInboxRows), 기록도 안 만들고, 그 줄은 'void' 그대로. 검은 창 응답에만 `voided` 한 줄.
 *
 * 로그는 code·건수만(원문·자산번호·MAC·호스트네임·업체명 금지) — 자세한 줄은 route 가 한 줄로 남김.
 *
 * 남의 기기(2026-12-16, 설계 docs/tasks/2026-12-16-overhaul-foreign-device.md §3·§6-2·§7-2):
 *   · 가르기는 prepareBlock 이 함(원문 `[업체명]` → owner.ts decideOwner) — 여기서는 `isForeignRecord` 로 **읽는 길만** 가름.
 *   · **같은 날 확인을 owner 에 따라 가름** — 우리 기기는 자산번호(readOverhaulActiveByKeys, 불변식 F 로 ours 만),
 *     남의 기기는 `foreign_key`(readOverhaulActiveByForeignKeys). 안 가르면 남의 번호가 우리 번호와 겹칠 때
 *     **가짜 "오늘 이 기기 기록이 이미 있어요"** 가 납니다.
 *   · 남의 기기 기록은 거울 스위치와 상관없이 늘 mirror_state 'off'(newRecordOf 한 곳) — 시트에 영영 안 붙음.
 *   · SQL 순서표 51번(블록 E) 전 DB 면 남의 기기만 손볼 것 `no_vendor_column`(우리 기기 상황 1·2 는 그대로 저장).
 */
import { randomUUID } from 'node:crypto';
import { applyOverhaulStock, type OverhaulStockTask } from './apply';
import { autoHoldText, carryHumanFields, decideAuto, diffOverhaulValues, replacedReasonText, type AutoHoldReason } from './autoRules';
import {
  OVERHAUL_COLLECT_AUTO_BUDGET_MS,
  OVERHAUL_COLLECT_AUTO_MAX,
  OVERHAUL_COLLECT_AUTO_MEMO_TAIL,
  OVERHAUL_COLLECT_AUTO_STOCK,
  OVERHAUL_COLLECT_CREATED_BY,
  OVERHAUL_COLLECT_INBOX_MAX,
  OVERHAUL_COLLECT_LOG_TAG,
  OVERHAUL_COLLECT_RATE_PER_10MIN,
  OVERHAUL_COLLECT_RATE_WINDOW_MS,
  OVERHAUL_FIELD_MAX,
  overhaulAssetKey,
  overhaulSheetSwitches,
  type OverhaulCollectCharset,
  type OverhaulInboxProblem,
} from './config';
import { collectProblemText, splitCollectBody, type CollectBlock, type CollectResultLine } from './collect';
import {
  countInboxNew,
  countInboxRecent,
  finishInboxRows,
  insertInboxRows,
  isOverhaulInboxError,
  markInboxDoneByScreen,
  readInboxRowForResolve,
  type InboxFinish,
  type InboxInsertItem,
  type InboxRow,
} from './collectStore';
import { judgeDevice, kstTodayOf } from './judge';
import { macKeysOf, matchByMac } from './mac';
import { isForeignRecord } from './owner';
import { newRecordOf, prepareBlock, type Prepared } from './prepare';
import { overhaulRawHash } from './rawStore';
import { readOverhaulInventory, type OverhaulInventory } from './source';
import {
  createOverhaulRecords,
  isOverhaulStoreError,
  readOverhaulActiveByForeignKeys,
  readOverhaulActiveByKeys,
  readOverhaulByIds,
  readOverhaulByMacKeys,
  readOverhaulIdsByRawHash,
  readOverhaulLatestByKeys,
  readOverhaulWorkMinutes,
  recordOverhaulStock,
  setOverhaulWorkMinutes,
  voidOverhaulRecordRow,
  type OverhaulSpecRow,
} from './store';
import type { DeviceJudgement, OverhaulSeenValues, StockResult } from './types';

export type CollectRunCounts = {
  blocks: number;
  /** 기록까지 된 기기 */
  saved: number;
  /** 이미 받은 원문(두 번 올림) */
  already: number;
  /** 손볼 것으로 남긴 기기 */
  pending: number;
  /** 아예 못 받은 기기(원문이 2만 자를 넘음) */
  rejected: number;
  /** 그중 남의 기기(= 원문에 업체명이 있던 기기) — **건수만**(업체명은 로그에 안 실음) */
  foreign: number;
  /** 자동 처리(④단계) — 스위치가 꺼져 있으면 모두 0 */
  autoOn: boolean;
  /** IT재고 사양을 실제로 바꾼 기기 */
  autoWritten: number;
  /** 자동으로 못 넣고 보류로 남긴 기기(기록은 해 둠) */
  autoHeld: number;
};

export type CollectRunResult =
  | { ok: true; lines: CollectResultLine[]; counts: CollectRunCounts }
  | { ok: false; code: 'no_table' | 'db_unavailable' | 'inbox_full' | 'rate_limited' };

/** Supabase 쪽 실패 → 창구 code(표 없음만 따로 — 42P01/PGRST205) */
function dbCode(err: unknown): 'no_table' | 'db_unavailable' {
  if (isOverhaulInboxError(err) && err.missingTable) return 'no_table';
  return 'db_unavailable';
}

type Entry = {
  block: CollectBlock;
  hash: string;
  line: CollectResultLine;
  /** 받은 원문함 줄(담았거나 이미 있던 것) */
  row?: InboxRow;
  /** ② 기록 만들기 대상인가 */
  candidate: boolean;
  /** 화면 [이 번호로 저장] — 사람이 고친 자산번호(없으면 원문 그대로) */
  assetOverride?: string;
};

function pend(e: Entry, problem: OverhaulInboxProblem): void {
  e.line.kind = 'pending';
  e.line.problem = problem;
  e.line.note = undefined;
  e.candidate = false;
}

/** 손볼 것으로 남길 줄 모으기(기록을 못 만든 기기 + 자동 처리가 보류한 기기) */
function finishOf(entries: readonly Entry[]): InboxFinish[] {
  const out: InboxFinish[] = [];
  for (const e of entries) {
    if (!e.row || e.row.state !== 'new') continue;
    if (e.line.kind === 'pending' && e.line.problem) out.push({ id: e.row.id, done: false, problem: e.line.problem });
  }
  return out;
}

export async function runOverhaulCollect(input: {
  blocks: readonly CollectBlock[];
  charset: OverhaulCollectCharset;
  /** 글자가 깨진 것 같음 — 원문함에는 담고 기록은 **안 만듦**(§2-2 (2)5) */
  broken: boolean;
  nowMs?: number;
}): Promise<CollectRunResult> {
  const nowMs = input.nowMs ?? Date.now();

  // ── 폭주 막기(§2-3 7) — 담기 전에
  try {
    if ((await countInboxNew()) >= OVERHAUL_COLLECT_INBOX_MAX) return { ok: false, code: 'inbox_full' };
    const since = new Date(nowMs - OVERHAUL_COLLECT_RATE_WINDOW_MS).toISOString();
    if ((await countInboxRecent(since)) >= OVERHAUL_COLLECT_RATE_PER_10MIN) return { ok: false, code: 'rate_limited' };
  } catch (err) {
    return { ok: false, code: dbCode(err) };
  }

  // ── 조각 → 줄 재료(같은 글이 두 번 들어 있으면 뒤 것은 "이미 받음")
  const entries: Entry[] = [];
  const seen = new Set<string>();
  const items: InboxInsertItem[] = [];
  for (const block of input.blocks) {
    const hint = block.rawAssetId.slice(0, OVERHAUL_FIELD_MAX.raw_asset_id);
    const e: Entry = {
      block,
      hash: block.tooLong ? '' : overhaulRawHash(block.text),
      // 업체명은 응답 글에만(받은 원문함에는 업체명 칸이 없음 — 설계 §12-1). prepare 뒤에 그 판정 값으로 덮어씀
      line: { assetHint: hint, vendorHint: block.rawVendor, kind: 'pending', problem: '' },
      candidate: false,
    };
    entries.push(e);
    if (block.tooLong || !e.hash) {
      // 표 검사(raw_text 1~20,000자)에 걸려 **담지 못함** — 잘라 담으면 원문이 아니게 되므로 안 담고 알려만 줌
      e.line.kind = 'rejected';
      e.line.problem = 'too_long';
      continue;
    }
    if (seen.has(e.hash)) {
      e.line.kind = 'already';
      continue;
    }
    seen.add(e.hash);
    items.push({
      rawHash: e.hash,
      rawText: block.text,
      textChars: block.text.length,
      rawFormat: block.format,
      assetHint: hint,
      charset: input.charset,
      batchIndex: items.length,
    });
  }

  // ── ① 받은 원문함에 먼저 담기(§2-3 8)
  let insertRows: Map<string, InboxRow>;
  try {
    const res = await insertInboxRows(randomUUID(), items);
    insertRows = res.rows;
  } catch (err) {
    return { ok: false, code: dbCode(err) };
  }
  for (const e of entries) {
    if (!e.hash) continue;
    const row = insertRows.get(e.hash);
    e.row = row;
    if (!row) {
      // 담지도 못했고 오류도 아님(있을 수 없음) — 사람이 웹앱에서 보게 손볼 것 글만
      if (e.line.kind !== 'rejected') e.line.kind = 'pending';
      continue;
    }
    if (row.state === 'done') {
      e.line.kind = 'already';
      continue;
    }
    if (row.state === 'void') {
      // 사람이 치운 글 — **되살리지 않고 기록도 안 만듦**(2026-12-17 사용자 "받은 사양중 지운건 다시 표시안되게"). 검은 창에만 한 줄
      e.line.kind = 'voided';
      continue;
    }
    // 'new' 일 때만 기록 만들기 대상(그 사이 사람이 치웠으면 그대로 두고 손볼 것으로만 알림)
    e.candidate = row.state === 'new' && e.line.kind !== 'rejected' && e.line.kind !== 'already';
  }

  // ── 글자가 깨진 것 같으면 기록은 안 만듦(원문은 위에서 담았음)
  if (input.broken) {
    for (const e of entries) if (e.candidate) pend(e, 'broken_text');
    await finishInboxRows(finishOf(entries));
    return { ok: true, lines: entries.map((e) => e.line), counts: countsOf(entries, OVERHAUL_COLLECT_AUTO_STOCK) };
  }

  const candidates = entries.filter((e) => e.candidate);
  if (!candidates.length) {
    return { ok: true, lines: entries.map((e) => e.line), counts: countsOf(entries, OVERHAUL_COLLECT_AUTO_STOCK) };
  }

  const out = await processCandidates(candidates, { nowMs, startedMs: Date.now(), confirmMac: false });
  // ── 받은 원문함 줄 갱신
  await finishInboxRows([...out.done, ...finishOf(entries)]);
  return { ok: true, lines: entries.map((e) => e.line), counts: countsOf(entries, OVERHAUL_COLLECT_AUTO_STOCK) };
}

// ───────── ② 기록 만들기 + ③ 자동 처리(창구·화면 [이 번호로 저장] 공용) ─────────

type ProcessOpts = {
  nowMs: number;
  /** 시간 벽 기준(이 시각부터 OVERHAUL_COLLECT_AUTO_BUDGET_MS) */
  startedMs: number;
  /** 사람이 "이 번호가 맞아요"로 MAC 보류를 넘김(화면 [이 번호로 저장]만) */
  confirmMac: boolean;
  /**
   * 사람이 "왜 다른지" 창을 보고 뚫은 막이(2026-12-18 D7) — `serial`·`sold`·`disposed`·`reshipped`.
   * confirmMac 과 **따로**(합치면 MAC 확인이 시리얼까지 통과시킴). seen 이 방금 읽은 값과 다르면 apply.ts 가 통째로 무시.
   */
  overrides?: readonly string[];
  /** 화면이 그때 본 두 시리얼·위치(§7-3) */
  seen?: OverhaulSeenValues;
  /**
   * 사람이 "IT재고 시리얼도 이 번호로" 를 켬(2026-12-18 D19) — 값은 apply.ts 가 **기록에서** 가져옴(화면 글자를 안 씀).
   * 창구 자동 길은 늘 undefined = 시리얼 칸을 한 글자도 안 건드림.
   */
  fixSerial?: boolean;
  /** 확인한 사람(이력 메모 꼬리에만) */
  by?: string;
};

/** 기록이 된 기기 — 자동 처리에 넘길 재료(스위치가 꺼져 있으면 안 만듦) */
type AutoItem = {
  e: Entry;
  p: Prepared;
  /** 기록(it_overhaul_specs) id */
  specId: string;
  specLabel: string;
  j: DeviceJudgement;
  /** 같은 날 앞 기록을 취소하고 새로 만든 경우의 알림 글(검은 창) */
  replacedNote: string;
};

/** 사양 6조각 이름(spec_label 의 `/` 6조각 순서 — specLabel.ts SPEC_SLOTS 와 같은 순서) */
const SPEC_PIECE_NAMES = ['CPU', '세대', '메모리', 'SSD', 'HDD', '그래픽'] as const;

/** IT재고 B 가 어느 조각이 달라졌나(조각 이름만 — 값 아님) */
function changedSpecPieces(before: string, after: string): string[] {
  const a = String(before ?? '').split('/');
  const b = String(after ?? '').split('/');
  const out: string[] = [];
  for (let i = 0; i < SPEC_PIECE_NAMES.length; i++) {
    if ((a[i] ?? '').trim().toUpperCase() !== (b[i] ?? '').trim().toUpperCase()) out.push(SPEC_PIECE_NAMES[i]);
  }
  return out;
}

async function processCandidates(candidates: Entry[], opts: ProcessOpts): Promise<{ done: InboxFinish[] }> {
  const { nowMs } = opts;
  const autoOn = OVERHAUL_COLLECT_AUTO_STOCK;
  const done: InboxFinish[] = [];

  // ── 기록 만들기 — IT재고 1회(읽기만)
  const today = kstTodayOf(nowMs);
  const mirrorOn = overhaulSheetSwitches().mirror;
  const inv = await readOverhaulInventory();
  const prepared = candidates.map((e) =>
    prepareBlock(e.block, inv, e.assetOverride !== undefined ? { index: e.block.index, assetId: e.assetOverride } : undefined),
  );

  // 같은 기기·같은 날 기록(취소 안 된 것) — 한 번에.
  // **owner 에 따라 갈라서 읽음**(§6-2) — 우리 기기는 자산번호, 남의 기기는 foreign_key(업체열쇠|종류:값).
  // 안 가르면 남의 A0001 과 우리 A0001 이 서로 "오늘 이미 있어요"가 됨(열쇠가 겹침).
  let sameDay = new Map<string, OverhaulSpecRow[]>();
  let foreignSameDay = new Map<string, OverhaulSpecRow[]>();
  try {
    const ourKeys: string[] = [];
    const foreignKeys: string[] = [];
    for (const p of prepared) {
      // 남의 기기는 열쇠가 비면(업체명만 있고 번호·시리얼·MAC 이 다 없음) 중복 막기 없음 — 덜 막는 쪽이 안전
      if (isForeignRecord(p)) {
        if (p.foreignKey) foreignKeys.push(p.foreignKey);
      } else if (p.assetKey) ourKeys.push(p.assetKey);
    }
    if (ourKeys.length) sameDay = byKeyOnDate(await readOverhaulActiveByKeys(ourKeys), today, assetKeyOf);
    if (foreignKeys.length) foreignSameDay = byKeyOnDate(await readOverhaulActiveByForeignKeys(foreignKeys), today, foreignKeyOf);
  } catch (err) {
    console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 같은 날 기록 읽기 실패`, codeOf(err));
    for (const e of candidates) pend(e, 'db_error');
    return { done };
  }

  const autoItems: AutoItem[] = [];
  const judgeOf = (p: Prepared) =>
    judgeDevice({
      record: { overhaulDate: today, serialRaw: p.serialRaw, serialAlts: p.serialAlts, specLabel: p.summary.specLabel, assetId: p.assetId, rawAssetId: p.block.rawAssetId },
      stock: p.stock ?? null,
      withdrawals: [], // 창구가 쓰는 판정은 serial.state 하나 — 반출·자산 이력은 안 읽음(설계 §1-4)
      movements: [],
      today,
    });

  for (let i = 0; i < candidates.length; i++) {
    const e = candidates[i];
    const p = prepared[i];
    // 번호 없음은 **우리 기기만** 막음(prepareBlock) — 남의 기기는 업체명만 있어도 기록함(§3 상황 3).
    // 'no_vendor'(남의 기기인데 업체명이 빔)는 **화면 칩이 있을 때만** 나는 값 — 창구는 edit 를 안 넘기므로 여기 올 수 없음.
    if (p.problem === 'no_asset_id') {
      pend(e, 'no_asset_id');
      continue;
    }
    if (p.problem === 'unreadable') {
      pend(e, 'unreadable');
      continue;
    }
    if (p.problem === 'too_long') {
      pend(e, 'too_long');
      continue;
    }
    if (p.find === 'read_failed') {
      // IT재고 탭을 못 읽음 → 사양 6조각을 화면과 같게 만들 수 없음(없음으로 보지 않음)
      pend(e, 'stock_read_failed');
      continue;
    }
    e.line.assetHint = p.assetId || e.line.assetHint;
    // 서버 판정(decideOwner)이 기준 — 우리 기기면 ''(응답 글에 업체명이 남지 않게)
    e.line.vendorHint = p.vendorName;

    // 같은 날 확인도 owner 에 따라 — 남의 기기는 foreign_key 로만 봄(자산번호로는 절대 안 봄 — 불변식 F)
    const foreign = isForeignRecord(p);
    const rows = (foreign ? foreignSameDay.get(p.foreignKey) : sameDay.get(p.assetKey)) ?? [];
    const sameRaw = rows.find((r) => r.raw_hash !== '' && r.raw_hash === p.rawHash);
    if (sameRaw) {
      e.line.kind = 'already';
      // 같은 글이 또 옴 — 앞 요청이 끊겨 IT재고에 아직 못 넣었으면 그때만 한 번 더(자동 켜짐·우리 기기·stock_spec_at 비어 있을 때).
      // 두 번 써도 글자가 안 늘어남(updateAssetInSheet 가 before 와 견주고 바뀐 칸만 씀)
      if (autoOn && !foreign && !sameRaw.stock_spec_at) {
        autoItems.push({ e, p, specId: sameRaw.id, specLabel: sameRaw.spec_label, j: judgeOf(p), replacedNote: '' });
      } else if (e.row) done.push({ id: e.row.id, done: true, specId: sameRaw.id });
      continue;
    }

    // 같은 날 다른 원문 — 자동 꺼짐이면 **사람만**(예전 그대로 보류), 켜짐이면 앞 기록을 취소로 남기고 새 것(우리 기기만, §5)
    let prevRow: OverhaulSpecRow | null = null;
    let replacedNote = '';
    let carry: ReturnType<typeof carryHumanFields> = {};
    let changedLabels: string[] = [];
    if (rows.length) {
      if (!autoOn || foreign || rows.length !== 1) {
        pend(e, 'same_day');
        continue;
      }
      prevRow = rows[0];
    }

    const j = judgeOf(p);
    // 작업자 = 원문 `[작업자]` 블록(수집 스크립트가 물어본 이니셜). 없으면 예전처럼 '' — 사람이 화면에서 적음.
    // created_by 는 그대로 'CMD'(누가 올렸는지는 모름 — 작업자와 다른 뜻).
    const record = { ...newRecordOf(p, today, e.block.rawWorker, j, mirrorOn), created_by: OVERHAUL_COLLECT_CREATED_BY };
    if (prevRow) {
      changedLabels = diffOverhaulValues(prevRow as unknown as Record<string, unknown>, record as unknown as Record<string, unknown>);
      carry = carryHumanFields(prevRow, record);
      Object.assign(record, carry);
      try {
        const v = await voidOverhaulRecordRow({
          id: prevRow.id,
          updatedAt: prevRow.updated_at,
          by: OVERHAUL_COLLECT_CREATED_BY,
          reason: replacedReasonText(changedLabels),
        });
        if (v.kind !== 'voided') {
          pend(e, 'same_day'); // 그 사이 앞 기록이 바뀜 — 사람이
          continue;
        }
      } catch (err) {
        console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 앞 기록 취소 실패`, codeOf(err));
        pend(e, 'db_error');
        continue;
      }
      replacedNote = `앞 기록은 취소로 남겼어요${changedLabels.length ? `(${changedLabels.join('·')} 바뀜)` : ''}`;
    }
    try {
      const [out] = await createOverhaulRecords([{ record, rawText: p.block.text }]);
      if (out.kind === 'inserted') {
        e.line.kind = 'saved';
        if (prevRow) await carryAfter(prevRow, out.id);
        if (autoOn && !foreign) {
          autoItems.push({ e, p, specId: out.id, specLabel: record.spec_label, j, replacedNote });
        } else {
          if (replacedNote) e.line.note = replacedNote;
          if (e.row) done.push({ id: e.row.id, done: true, specId: out.id });
        }
      } else if (out.kind === 'duplicate' && (out.index === 'asset_day' || out.index === 'foreign_day')) {
        // 그 사이 같은 기기·같은 날 기록이 생김 — 같은 원문인지 다시 봄(어느 색인에 걸렸는지 그대로 따라감)
        const again =
          out.index === 'foreign_day'
            ? (byKeyOnDate(await readOverhaulActiveByForeignKeys([p.foreignKey]), today, foreignKeyOf).get(p.foreignKey) ?? [])
            : (byKeyOnDate(await readOverhaulActiveByKeys([p.assetKey]), today, assetKeyOf).get(p.assetKey) ?? []);
        const hit = again.find((r) => r.raw_hash === p.rawHash);
        if (hit) {
          e.line.kind = 'already';
          if (e.row) done.push({ id: e.row.id, done: true, specId: hit.id });
        } else pend(e, 'same_day');
      } else if (out.kind === 'no_vendor_column') {
        // SQL 순서표 51번(블록 E) 전 DB — 남의 기기를 "우리 기기"로 섞지 않으려고 **안 넣음**(§7-2).
        // 우리 기기(상황 1·2)는 이 DB 에서도 그대로 저장됨.
        pend(e, 'no_vendor_column');
      } else {
        console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 기록 넣기 거절`, out.kind === 'invalid' || out.kind === 'failed' ? out.code : out.kind);
        pend(e, 'db_error');
      }
    } catch (err) {
      console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 기록 넣기 실패`, codeOf(err));
      pend(e, 'db_error');
    }
  }

  // ── 자동 처리(자동 스위치가 꺼져 있으면 autoItems 가 비어 여기서 끝 — 시트·MAC 읽기 0)
  if (autoItems.length) await runAuto(autoItems, inv, opts, done);
  return { done };
}

/** 앞 기록을 취소하고 새로 만든 뒤, 사람이 적은 칸 중 별도 칸(소요시간·적어 둔 선반)을 이어받음 — 실패는 로그만(기록은 이미 됨) */
async function carryAfter(prev: OverhaulSpecRow, newId: string): Promise<void> {
  try {
    const minutes = await readOverhaulWorkMinutes([prev.id]);
    const m = minutes?.get(prev.id);
    if (typeof m === 'number') await setOverhaulWorkMinutes(newId, m);
  } catch (err) {
    console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 소요시간 이어받기 실패`, codeOf(err));
  }
  try {
    if (prev.placed_location) await recordOverhaulStock(newId, { placedLocation: prev.placed_location });
  } catch (err) {
    console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 적어 둔 위치 이어받기 실패`, codeOf(err));
  }
}

/**
 * 자동 처리 — 기록이 된 기기를 IT재고 사양(B)에 넣음(설계 §6 ⑥~⑩). 쓰기는 apply.ts 한 길, **location 안 넘김**.
 * 보류(pend)는 줄을 'new'+이유로 남기고, 끝난 것(넣음·이미 같음·apply 가 안 쓰기로 함)은 done 에 더함.
 */
async function runAuto(items: AutoItem[], inv: OverhaulInventory, opts: ProcessOpts, done: InboxFinish[]): Promise<void> {
  const markDone = (it: AutoItem) => {
    if (it.e.row) done.push({ id: it.e.row.id, done: true, specId: it.specId });
  };

  // 같은 번호가 이번 올리기에 또 있으면 앞 하나만(같은 줄에 두 번 쓰지 않게)
  const seenKeys = new Set<string>();
  const list: AutoItem[] = [];
  for (const it of items) {
    if (seenKeys.has(it.p.assetKey)) {
      it.e.line.note = '같은 번호가 이번에 또 있어 한 번만 넣어요';
      markDone(it);
      continue;
    }
    seenKeys.add(it.p.assetKey);
    list.push(it);
  }

  // ⑥ MAC 으로 지난 기록 찾기(우리 기기만 — 불변식 F, 한 번에 묶음)
  let past: { assetKey: string; macAddress: string }[] = [];
  const macKeys = [...new Set(list.flatMap((it) => macKeysOf(it.p.macAddress)))];
  if (macKeys.length) {
    try {
      past = await readOverhaulByMacKeys(macKeys);
    } catch (err) {
      console.warn(`${OVERHAUL_COLLECT_LOG_TAG} MAC 기록 읽기 실패`, codeOf(err));
      for (const it of list) pend(it.e, 'db_error'); // MAC 으로 확인을 못 했으니 자동으로 안 넣음
      return;
    }
  }

  // ⑦ 가르기(순수)
  const applyList: AutoItem[] = [];
  for (const it of list) {
    const { p } = it;
    const d = decideAuto({
      foreign: false,
      stockReadFailed: inv.failed.length > 0,
      pcCount: inv.pcKeyCount.get(p.assetKey) ?? 0,
      inOtherTab: inv.otherKeys.has(p.assetKey),
      mac: matchByMac(p.macAddress, p.assetKey, past),
      serialBlocks: it.j.serial.blocksStock,
      confirmMac: opts.confirmMac,
      // 시리얼 다름은 **따로** 뚫음(confirmMac 과 섞지 않음 — D18)
      confirmSerial: (opts.overrides ?? []).includes('serial'),
    });
    if (d.kind === 'apply' && p.stock) applyList.push(it);
    else if (d.kind === 'hold') pend(it.e, d.reason);
    else pend(it.e, 'not_in_stock');
  }
  if (!applyList.length) return;

  // 한 요청 상한 — 넘는 분은 보류(화면에서)
  const limited = applyList.slice(OVERHAUL_COLLECT_AUTO_MAX);
  for (const it of limited) pend(it.e, 'auto_limit');
  const targets = applyList.slice(0, OVERHAUL_COLLECT_AUTO_MAX);

  // ⑧ 그 기기 '가장 최근 기록'이 방금 만든 것일 때만(옛 날짜 원문이 최신 사양을 덮지 않게)
  let latest: Map<string, OverhaulSpecRow>;
  try {
    latest = await readOverhaulLatestByKeys(targets.map((t) => t.p.assetKey));
  } catch (err) {
    console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 최근 기록 읽기 실패`, codeOf(err));
    for (const it of targets) pend(it.e, 'db_error');
    return;
  }
  const tasks: OverhaulStockTask[] = [];
  const taskOf = new Map<string, AutoItem>();
  for (const it of targets) {
    const rec = latest.get(it.p.assetKey);
    if (!rec || rec.id !== it.specId) {
      it.e.line.note = '더 최근 기록이 있어 IT재고는 안 바꿨어요';
      markDone(it);
      continue;
    }
    const key = it.p.assetKey;
    taskOf.set(key, it);
    tasks.push({
      key,
      row: it.p.stock ?? null,
      record: { id: it.specId, specLabel: it.specLabel, overhaulDate: rec.overhaul_date, serialRaw: rec.serial_raw },
      judgement: it.j,
      // ★ location 을 넘기지 않음 — 위치(J)는 자동으로 절대 안 씀(설계 §2 3번·§6)
      spec: true,
      // 사람이 확인 창에서 켰을 때만 — 자동 길은 undefined(시리얼 칸 안 건드림)
      serial: opts.fixSerial === true,
      memoTail: OVERHAUL_COLLECT_AUTO_MEMO_TAIL,
      // 사람이 뚫은 막이(화면 [맞아요, 넣어요]만) — 창구 자동 길은 늘 undefined = 예전 그대로
      overrides: opts.overrides,
      seen: opts.seen,
      confirmBy: opts.by,
    });
  }
  if (!tasks.length) return;

  // ⑨ 쓰기 — apply.ts 한 길(OVERHAUL_STOCK_WRITE 두 번째 스위치도 거기서 먼저 막음)
  let applied: Awaited<ReturnType<typeof applyOverhaulStock>>;
  try {
    applied = await applyOverhaulStock(tasks, { stopAtMs: opts.startedMs + OVERHAUL_COLLECT_AUTO_BUDGET_MS });
  } catch (err) {
    console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 자동 쓰기 실패`, codeOf(err));
    for (const t of tasks) {
      const it = taskOf.get(t.key);
      if (it) pend(it.e, 'sheet_quota');
    }
    return;
  }

  // ⑩ 결과를 줄에 적기
  for (const o of applied.results) {
    const it = taskOf.get(o.key);
    if (!it || !o.spec) continue;
    const s = o.spec;
    const lead = it.replacedNote ? `${it.replacedNote} · ` : '';
    // 시리얼을 같이 고쳤을 때만 뒤에 한 토막(안 켰으면 o.serial 이 없어 **글자가 예전과 같음**)
    const tail = serialNoteOf(o.serial);
    if (s.state === 'written') {
      const pieces = changedSpecPieces(it.p.stock?.specLabel ?? '', it.specLabel);
      it.e.line.note = `${lead}사양 넣음${pieces.length ? `(${pieces.join('·')})` : ''}${tail}`;
      markDone(it);
    } else if (s.state === 'same') {
      it.e.line.note = `${lead}이미 같은 사양이에요${tail}`;
      markDone(it);
    } else if (s.state === 'off') {
      it.e.line.note = `${lead}IT재고 쓰기가 꺼져 있어 기록만 했어요`;
      markDone(it);
    } else if (s.state === 'skipped' || s.state === 'refused') {
      // apply.ts 가 안 쓰기로 함(판매·폐기·다시 나감·시리얼 다름 등) — 기록은 됐고 이유는 그 글 그대로
      it.e.line.note = `${lead}IT재고는 안 바꿨어요 — ${s.text}${tail}`;
      markDone(it);
    } else {
      // error(구글 한도·쓰기 실패)·stopped(시간·한도) — 못 넣었으니 보류로
      pend(it.e, 'sheet_quota');
    }
  }
}

/** 시리얼 칸 결과 한 토막 — 안 켰으면(undefined) **빈 글자**라 예전 글과 글자까지 같음 */
function serialNoteOf(s: StockResult | undefined): string {
  if (!s) return '';
  if (s.state === 'written') return ' · 시리얼도 넣음';
  if (s.state === 'same') return '';
  return ` · 시리얼은 안 바꿨어요(${s.text})`;
}

// ───────── 화면 [이 번호로 저장] — 보류 줄 한 건을 그 자리에서 ─────────

export type ResolveInboxResult =
  | { ok: true; kind: 'done'; message: string }
  | { ok: true; kind: 'hold'; problem: OverhaulInboxProblem; message: string }
  | { ok: false; error: string };

/**
 * 받은 원문함의 손볼 것(state 'new') 한 줄을 **그 자리에서** 처리(설계 §0 요청 1·4 — [담기] 없이).
 * 서버가 원문을 직접 읽어 창구와 **같은 길**(processCandidates)로 기록을 만들고 자동 처리까지 돔 — 화면 말(번호·확인)만 받음.
 *  · assetId 가 있으면 그 번호로(없으면 원문 번호 그대로). 번호를 고쳤고 같은 글로 만든 옛 기록이 다른 번호에 살아 있으면 그 기록은 취소로 남김.
 *  · confirmMac — "번호가 맞아요"(MAC 보류만 넘김. 겹친 번호·시리얼 다름·IT재고 없음은 못 넘김).
 * 끝나면 줄을 done(done_via 'screen')으로, 못 넣었으면 new + 이유로.
 */
export async function resolveOverhaulInboxRow(input: {
  id: string;
  assetId?: string;
  confirmMac: boolean;
  by: string;
  /** "왜 다른지" 창에서 사람이 확인한 막이(2026-12-18) — 없으면 예전과 똑같이 막힘 */
  overrides?: readonly string[];
  /** 그 창이 보여 준 두 시리얼·위치 — 방금 읽은 값과 글자가 같을 때만 overrides 가 통함 */
  seen?: OverhaulSeenValues;
  /** "IT재고 시리얼도 이 번호로" 체크(2026-12-18 D19) — 값은 서버가 기록에서 가져옴 */
  fixSerial?: boolean;
}): Promise<ResolveInboxResult> {
  try {
    const row = await readInboxRowForResolve(input.id);
    if (!row) return { ok: false, error: '그 줄을 찾지 못했어요 — 🔄 로 다시 읽어 주세요.' };
    if (row.state !== 'new') return { ok: false, error: '이미 처리했거나 치운 줄이에요 — 🔄 로 다시 읽어 주세요.' };
    const split = splitCollectBody(row.text);
    if (!split.ok || split.blocks.length < 1) return { ok: false, error: '원문을 읽지 못했어요 — 이 줄은 🗑 지우고 다시 올려 주세요.' };
    const block = split.blocks[0];
    const typed = typeof input.assetId === 'string' ? input.assetId.normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
    const entry: Entry = {
      block,
      hash: row.rawHash,
      line: { assetHint: row.assetHint || block.rawAssetId, vendorHint: block.rawVendor, kind: 'pending', problem: '' },
      row: { id: row.id, rawHash: row.rawHash, state: row.state, problem: row.problem, specId: null, updatedAt: row.updatedAt },
      candidate: true,
      assetOverride: typed || undefined,
    };

    // 번호를 고쳤으면 같은 글로 만든 옛 기록(다른 번호)을 취소로 남김 — 안 그러면 같은 사양이 두 기기에 살아 있음
    if (typed) await voidWrongNumberRecords(row.rawHash, typed);

    const nowMs = Date.now();
    const out = await processCandidates([entry], {
      nowMs,
      startedMs: nowMs,
      confirmMac: input.confirmMac === true,
      overrides: input.overrides,
      seen: input.seen,
      fixSerial: input.fixSerial === true,
      by: input.by,
    });
    const done = out.done.find((d) => d.done && d.id === row.id);
    if (done && done.done) {
      const r = await markInboxDoneByScreen({ id: row.id, specId: done.specId, by: input.by, expectUpdatedAt: row.updatedAt });
      if (r === 'conflict') return { ok: false, error: '그 사이 이 줄이 바뀌었어요 — 🔄 로 다시 읽어 주세요.' };
      return { ok: true, kind: 'done', message: entry.line.note || (entry.line.kind === 'already' ? '이미 저장돼 있어요' : '저장했어요') };
    }
    if (entry.line.kind === 'pending' && entry.line.problem) {
      await finishInboxRows([{ id: row.id, done: false, problem: entry.line.problem }]);
      const text = autoHoldText(entry.line.problem) || collectProblemText(entry.line.problem);
      return { ok: true, kind: 'hold', problem: entry.line.problem, message: text };
    }
    return { ok: false, error: '처리하지 못했어요 — 잠시 뒤 다시 해 주세요.' };
  } catch (err) {
    console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 화면 저장 실패`, codeOf(err));
    return { ok: false, error: '처리하지 못했어요 — 잠시 뒤 다시 해 주세요.' };
  }
}

/** 같은 글(지문)로 만든 살아 있는 기록 중 다른 번호에 붙은 것을 취소로(사람이 번호를 바로잡은 경우) */
async function voidWrongNumberRecords(rawHash: string, typedAssetId: string): Promise<void> {
  const newKey = overhaulAssetKey(typedAssetId);
  const live = (await readOverhaulIdsByRawHash([rawHash])).filter((r) => !r.voided_at && overhaulAssetKey(r.asset_id) !== newKey);
  if (!live.length) return;
  const full = await readOverhaulByIds(live.map((r) => r.id));
  for (const r of full) {
    if (r.voided_at) continue;
    await voidOverhaulRecordRow({ id: r.id, updatedAt: r.updated_at, by: OVERHAUL_COLLECT_CREATED_BY, reason: '번호를 바로잡아 다시 저장(CMD 보류)' });
  }
}

/** 우리 기기 열쇠(자산번호) · 남의 기기 열쇠(업체|종류:값) — 두 읽기가 서로 다른 칸으로 묶이게 */
const assetKeyOf = (r: OverhaulSpecRow) => r.asset_key;
const foreignKeyOf = (r: OverhaulSpecRow) => r.foreign_key;

/** 그날 기록만 열쇠별로 — keyOf 로 어느 칸으로 묶을지 고름(우리 기기 asset_key / 남의 기기 foreign_key) */
function byKeyOnDate(
  rows: readonly OverhaulSpecRow[],
  date: string,
  keyOf: (row: OverhaulSpecRow) => string,
): Map<string, OverhaulSpecRow[]> {
  const m = new Map<string, OverhaulSpecRow[]>();
  for (const r of rows) {
    if (r.overhaul_date !== date) continue;
    const key = keyOf(r);
    if (!key) continue;
    const list = m.get(key);
    if (list) list.push(r);
    else m.set(key, [r]);
  }
  return m;
}

function codeOf(err: unknown): string {
  if (isOverhaulStoreError(err) || isOverhaulInboxError(err)) return err.code;
  const e = err as { code?: unknown; name?: unknown } | null;
  return String(e?.code ?? e?.name ?? 'unknown');
}

function countsOf(entries: readonly Entry[], autoOn: boolean): CollectRunCounts {
  return {
    blocks: entries.length,
    saved: entries.filter((e) => e.line.kind === 'saved').length,
    already: entries.filter((e) => e.line.kind === 'already').length,
    pending: entries.filter((e) => e.line.kind === 'pending').length,
    rejected: entries.filter((e) => e.line.kind === 'rejected').length,
    // 업체명이 붙은 기기 수만(이름은 로그에 안 나감 — 창구 로그 규칙)
    foreign: entries.filter((e) => e.line.vendorHint !== '').length,
    autoOn,
    autoWritten: entries.filter((e) => (e.line.note ?? '').includes('사양 넣음')).length,
    autoHeld: autoOn ? entries.filter((e) => e.line.kind === 'pending' && isHoldProblem(e.line.problem)).length : 0,
  };
}

const HOLD_SET: ReadonlySet<string> = new Set<AutoHoldReason>([
  'stock_read_failed',
  'not_pc',
  'not_in_stock',
  'dup_asset',
  'mac_other',
  'mac_many',
  'serial_different',
  'auto_limit',
  'sheet_quota',
]);
function isHoldProblem(p: string): boolean {
  return HOLD_SET.has(p);
}
