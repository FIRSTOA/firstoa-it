import 'server-only';
/**
 * CMD 올리기 창구의 "일" 한 길(설계 docs/tasks/2026-12-15-overhaul-collect.md §2-3).
 *   ① 받은 원문함에 **먼저** 담음(뒤 단계가 실패해도 원문을 안 잃음 — 오버홀 PC 에는 파일이 없음)
 *   ② 기록 만들기 — IT재고 listAllAssets **1회(읽기만)** → 조각마다 prepareBlock → judgeDevice(빈 반출·이력) → 같은 날 확인 → createOverhaulRecords
 *   ③ 받은 원문함 줄 갱신(기록됨 / 손볼 것 + 이유 코드)
 *
 * **바깥에 아무것도 안 씀** — 구글시트·네이버·카톡 쓰기 0(sheetMirror·apply·runOverhaulMirror·enqueueOutbox 를 import 하지 않음).
 * 창구가 만든 기록은 거울이 켜져 있으면 mirror_state 'pending' → **사람이 /overhaul 에서 🔁 를 누를 때** 시트에 붙음.
 * 로그는 code·건수만(원문·자산번호·호스트네임 금지) — 자세한 줄은 route 가 한 줄로 남김.
 */
import { randomUUID } from 'node:crypto';
import {
  OVERHAUL_COLLECT_CREATED_BY,
  OVERHAUL_COLLECT_INBOX_MAX,
  OVERHAUL_COLLECT_LOG_TAG,
  OVERHAUL_COLLECT_RATE_PER_10MIN,
  OVERHAUL_COLLECT_RATE_WINDOW_MS,
  OVERHAUL_FIELD_MAX,
  overhaulSheetSwitches,
  type OverhaulCollectCharset,
  type OverhaulInboxProblem,
} from './config';
import type { CollectBlock, CollectResultLine } from './collect';
import {
  countInboxNew,
  countInboxRecent,
  finishInboxRows,
  insertInboxRows,
  isOverhaulInboxError,
  type InboxFinish,
  type InboxInsertItem,
  type InboxRow,
} from './collectStore';
import { judgeDevice, kstTodayOf } from './judge';
import { newRecordOf, prepareBlock } from './prepare';
import { overhaulRawHash } from './rawStore';
import { readOverhaulInventory } from './source';
import { createOverhaulRecords, isOverhaulStoreError, readOverhaulActiveByKeys, type OverhaulSpecRow } from './store';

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
};

function pend(e: Entry, problem: OverhaulInboxProblem): void {
  e.line.kind = 'pending';
  e.line.problem = problem;
  e.candidate = false;
}

/** 손볼 것으로 남길 줄 모으기(기록을 못 만든 기기) */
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
      line: { assetHint: hint, kind: 'pending', problem: '' },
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
    // 'new' 일 때만 기록 만들기 대상(그 사이 사람이 치웠으면 그대로 두고 손볼 것으로만 알림)
    e.candidate = row.state === 'new' && e.line.kind !== 'rejected' && e.line.kind !== 'already';
  }

  // ── 글자가 깨진 것 같으면 기록은 안 만듦(원문은 위에서 담았음)
  if (input.broken) {
    for (const e of entries) if (e.candidate) pend(e, 'broken_text');
    await finishInboxRows(finishOf(entries));
    return { ok: true, lines: entries.map((e) => e.line), counts: countsOf(entries) };
  }

  const candidates = entries.filter((e) => e.candidate);
  if (!candidates.length) {
    return { ok: true, lines: entries.map((e) => e.line), counts: countsOf(entries) };
  }

  // ── ② 기록 만들기 — IT재고 1회(읽기만)
  const today = kstTodayOf(nowMs);
  const mirrorOn = overhaulSheetSwitches().mirror;
  const inv = await readOverhaulInventory();
  const prepared = candidates.map((e) => prepareBlock(e.block, inv, undefined));

  // 같은 기기·같은 날 기록(취소 안 된 것) — 한 번에
  let sameDay = new Map<string, OverhaulSpecRow[]>();
  try {
    const keys = prepared.map((p) => p.assetKey).filter(Boolean);
    if (keys.length) sameDay = byKeyOnDate(await readOverhaulActiveByKeys(keys), today);
  } catch (err) {
    console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 같은 날 기록 읽기 실패`, codeOf(err));
    for (const e of candidates) pend(e, 'db_error');
    await finishInboxRows(finishOf(entries));
    return { ok: true, lines: entries.map((e) => e.line), counts: countsOf(entries) };
  }

  const done: InboxFinish[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const e = candidates[i];
    const p = prepared[i];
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

    const rows = sameDay.get(p.assetKey) ?? [];
    const sameRaw = rows.find((r) => r.raw_hash !== '' && r.raw_hash === p.rawHash);
    if (sameRaw) {
      e.line.kind = 'already';
      if (e.row) done.push({ id: e.row.id, done: true, specId: sameRaw.id });
      continue;
    }
    if (rows.length) {
      // 덮어쓰기는 **사람만**(화면 ☑ 나중 것으로 바꾸기)
      pend(e, 'same_day');
      continue;
    }

    const j = judgeDevice({
      record: { overhaulDate: today, serialRaw: p.serialRaw, specLabel: p.summary.specLabel, assetId: p.assetId, rawAssetId: p.block.rawAssetId },
      stock: p.stock ?? null,
      withdrawals: [], // 창구가 쓰는 판정은 serial.state 하나 — 반출·자산 이력은 안 읽음(설계 §1-4)
      movements: [],
      today,
    });
    const record = { ...newRecordOf(p, today, '', j, mirrorOn), created_by: OVERHAUL_COLLECT_CREATED_BY };
    try {
      const [out] = await createOverhaulRecords([{ record, rawText: p.block.text }]);
      if (out.kind === 'inserted') {
        e.line.kind = 'saved';
        if (e.row) done.push({ id: e.row.id, done: true, specId: out.id });
      } else if (out.kind === 'duplicate' && out.index === 'asset_day') {
        // 그 사이 같은 기기·같은 날 기록이 생김 — 같은 원문인지 다시 봄
        const again = byKeyOnDate(await readOverhaulActiveByKeys([p.assetKey]), today).get(p.assetKey) ?? [];
        const hit = again.find((r) => r.raw_hash === p.rawHash);
        if (hit) {
          e.line.kind = 'already';
          if (e.row) done.push({ id: e.row.id, done: true, specId: hit.id });
        } else pend(e, 'same_day');
      } else {
        console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 기록 넣기 거절`, out.kind === 'invalid' || out.kind === 'failed' ? out.code : out.kind);
        pend(e, 'db_error');
      }
    } catch (err) {
      console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 기록 넣기 실패`, codeOf(err));
      pend(e, 'db_error');
    }
  }

  // ── ③ 받은 원문함 줄 갱신
  await finishInboxRows([...done, ...finishOf(entries)]);
  return { ok: true, lines: entries.map((e) => e.line), counts: countsOf(entries) };
}

function byKeyOnDate(rows: readonly OverhaulSpecRow[], date: string): Map<string, OverhaulSpecRow[]> {
  const m = new Map<string, OverhaulSpecRow[]>();
  for (const r of rows) {
    if (r.overhaul_date !== date) continue;
    const list = m.get(r.asset_key);
    if (list) list.push(r);
    else m.set(r.asset_key, [r]);
  }
  return m;
}

function codeOf(err: unknown): string {
  if (isOverhaulStoreError(err) || isOverhaulInboxError(err)) return err.code;
  const e = err as { code?: unknown; name?: unknown } | null;
  return String(e?.code ?? e?.name ?? 'unknown');
}

function countsOf(entries: readonly Entry[]): CollectRunCounts {
  return {
    blocks: entries.length,
    saved: entries.filter((e) => e.line.kind === 'saved').length,
    already: entries.filter((e) => e.line.kind === 'already').length,
    pending: entries.filter((e) => e.line.kind === 'pending').length,
    rejected: entries.filter((e) => e.line.kind === 'rejected').length,
  };
}
