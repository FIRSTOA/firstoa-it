import 'server-only';
/**
 * CMD 올리기 창구의 "일" 한 길(설계 docs/tasks/2026-12-15-overhaul-collect.md §2-3).
 *   ① 받은 원문함에 **먼저** 담음(뒤 단계가 실패해도 원문을 안 잃음 — 오버홀 PC 에는 파일이 없음)
 *   ② 기록 만들기 — IT재고 listAllAssets **1회(읽기만)** → 조각마다 prepareBlock → judgeDevice(빈 반출·이력) → 같은 날 확인 → createOverhaulRecords
 *   ③ 받은 원문함 줄 갱신(기록됨 / 손볼 것 + 이유 코드)
 *
 * **사람이 치운(void) 줄은 같은 글이 다시 올라와도 안 받습니다**(2026-12-17 사용자 "받은 사양중 지운건 다시 표시안되게 해주고") —
 *   되살리지 않고(collectStore.insertInboxRows), 기록도 안 만들고, 그 줄은 'void' 그대로. 검은 창 응답에만 `voided` 한 줄.
 *
 * **바깥에 아무것도 안 씀** — 구글시트·네이버·카톡 쓰기 0(sheetMirror·apply·runOverhaulMirror·enqueueOutbox 를 import 하지 않음).
 * 창구가 만든 기록은 거울이 켜져 있으면 mirror_state 'pending' → **사람이 /overhaul 에서 🔁 를 누를 때** 시트에 붙음.
 * 로그는 code·건수만(원문·자산번호·호스트네임·업체명 금지) — 자세한 줄은 route 가 한 줄로 남김.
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
import { isForeignRecord } from './owner';
import { newRecordOf, prepareBlock } from './prepare';
import { overhaulRawHash } from './rawStore';
import { readOverhaulInventory } from './source';
import {
  createOverhaulRecords,
  isOverhaulStoreError,
  readOverhaulActiveByForeignKeys,
  readOverhaulActiveByKeys,
  type OverhaulSpecRow,
} from './store';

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
    await finishInboxRows(finishOf(entries));
    return { ok: true, lines: entries.map((e) => e.line), counts: countsOf(entries) };
  }

  const done: InboxFinish[] = [];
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

  // ── ③ 받은 원문함 줄 갱신
  await finishInboxRows([...done, ...finishOf(entries)]);
  return { ok: true, lines: entries.map((e) => e.line), counts: countsOf(entries) };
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

function countsOf(entries: readonly Entry[]): CollectRunCounts {
  return {
    blocks: entries.length,
    saved: entries.filter((e) => e.line.kind === 'saved').length,
    already: entries.filter((e) => e.line.kind === 'already').length,
    pending: entries.filter((e) => e.line.kind === 'pending').length,
    rejected: entries.filter((e) => e.line.kind === 'rejected').length,
    // 업체명이 붙은 기기 수만(이름은 로그에 안 나감 — 창구 로그 규칙)
    foreign: entries.filter((e) => e.line.vendorHint !== '').length,
  };
}
