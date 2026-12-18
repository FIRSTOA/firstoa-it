'use server';

/**
 * 📥 CMD 로 받은 원문함(it_overhaul_inbox) 화면 액션 — 설계 docs/tasks/2026-12-15-overhaul-collect.md §4·C5.
 * async 함수만 export('use server'). revalidatePath 없음(돌려준 값으로 화면이 갱신 — CLAUDE.md 속도 절).
 *
 * 지킬 것
 *  - 표를 읽고 쓰는 길은 lib/overhaulSpec/collectStore.ts 한 곳(여기서는 부르기만) — 기록 표는 store.ts 의 읽기 하나만.
 *  - **원문(raw_text)이 브라우저로 가는 길은 takeOverhaulInbox([담기]) 하나** — 목록·[기록됨] 표시·오류 문구에 원문·호스트네임을 넣지 말 것.
 *  - [기록됨] 표시는 **화면 말을 믿지 않음**: 줄마다 지문(raw_hash)으로 살아 있는 기록이 정말 있는지 서버가 다시 보고,
 *    동시 수정은 DB 가 준 updated_at 글자 그대로(그 사이 누가 손댔으면 건너뜀).
 *  - 여기서 구글시트·IT재고·카톡에 쓰는 코드를 만들지 말 것(시트 등록 🔁·위치 적기는 기존 길 그대로).
 * 로그인(G): 전부 requireUser() + 같은 사이트 요청 확인. 창구(POST /api/export/overhaul/collect)는 열쇠로만 막는 예외 자리.
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { OVERHAUL_COLLECT_AUTO_STOCK, OVERHAUL_COLLECT_LOG_TAG, OVERHAUL_FIELD_MAX, OVERHAUL_INBOX_FIELD_MAX } from '@/lib/overhaulSpec/config';
import { stockSpecFromRecord } from '@/lib/overhaulSpec/apply';
import { splitCollectBody } from '@/lib/overhaulSpec/collect';
import { resolveOverhaulInboxRow } from '@/lib/overhaulSpec/collectRun';
import { buildOverhaulConfirm, overhaulDiffValues, parseOverhaulOverrides, parseOverhaulSeen } from '@/lib/overhaulSpec/diff';
import { judgeDevice, kstDateOf, kstTodayOf, pickTwoLatest } from '@/lib/overhaulSpec/judge';
import { isForeignRecord } from '@/lib/overhaulSpec/owner';
import { parseOverhaulRaw } from '@/lib/overhaulSpec/parse';
import { readOverhaulInventory } from '@/lib/overhaulSpec/source';
import { summarizeOverhaul } from '@/lib/overhaulSpec/summary';
import {
  countInboxNew,
  isOverhaulInboxError,
  listInbox,
  markInboxDoneByScreen,
  readInboxRowForResolve,
  readInboxTexts,
  restoreInboxRows,
  voidInboxRows,
} from '@/lib/overhaulSpec/collectStore';
import { prepareBlock, str } from '@/lib/overhaulSpec/prepare';
import { isOverhaulStoreError, readOverhaulActiveByKeys, readOverhaulByIds, readOverhaulIdsByRawHash } from '@/lib/overhaulSpec/store';
import type {
  OverhaulInboxDiffResult,
  OverhaulInboxListResult,
  OverhaulInboxMarkResult,
  OverhaulInboxResolveResult,
  OverhaulInboxRestoreResult,
  OverhaulInboxRowView,
  OverhaulInboxTakeResult,
  OverhaulInboxVoidResult,
  OverhaulSeenValues,
} from '@/lib/overhaulSpec/types';

/** 한 번에 다룰 줄 수(collectStore 도 40 으로 자름) */
const IDS_MAX = 40;

type Fail = { ok: false; error: string; missingTable?: boolean };

const fail = (error: string): Fail => ({ ok: false, error });

async function guard(): Promise<string | null> {
  const h = await headers();
  return isSameSiteRequest(h) ? null : '이 앱 화면에서만 할 수 있어요.';
}

/** 예외 → 화면 문구(값 없음). 표 없음(SQL 47 전)은 missingTable → 화면 "SQL 먼저" 띠 */
function failFrom(err: unknown, step: string): Fail {
  if (isOverhaulInboxError(err) || isOverhaulStoreError(err)) {
    return err.missingTable ? { ok: false, error: err.message, missingTable: true } : { ok: false, error: err.message };
  }
  const e = err as { code?: unknown; name?: unknown } | null;
  console.error(`${OVERHAUL_COLLECT_LOG_TAG} 화면 ${step} 실패`, String(e?.code ?? e?.name ?? 'unknown'));
  return fail('처리하지 못했어요 — 잠시 뒤 다시 해 주세요.');
}

/** uuid 꼴만, 겹침 빼고 IDS_MAX 까지(화면이 보낸 값을 믿지 않음) */
function parseIds(v: unknown): string[] {
  const list = Array.isArray(v) ? v : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const one of list) {
    const id = parseUuid(one);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= IDS_MAX) break;
  }
  return out;
}

/** 적는 사람 — 로그인 이름이 있으면 그것, 없으면 화면이 넘긴 이름('' 도 됨) */
function nameOf(user: { name?: string } | null, given: unknown, max: number): string {
  const login = str(user?.name ?? '', max);
  return login || str(given, max);
}

const NO_DB = 'Supabase 설정이 없어요 — 관리자에게 알려 주세요.';
const ASSET_TOO_LONG = `자산번호는 ${OVERHAUL_FIELD_MAX.asset_id}자까지예요.`;

// ───────── ① 목록(열 때 1번 + 🔄 — 폴링 없음) ─────────

/**
 * 받은 원문 목록 — 손볼 것(state 'new') 먼저 읽고, 접힌 "받은 것 전부"에 쓸 최근 줄을 같이.
 * **raw_text 는 안 읽음**(collectStore LIST_COLS). newCount 는 목록 한도와 상관없는 전체 건수.
 */
export async function listOverhaulInbox(): Promise<OverhaulInboxListResult> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  if (!isSupabaseConfigured()) return fail(NO_DB);
  try {
    const [todo, recent, newCount] = await Promise.all([listInbox({ state: 'new' }), listInbox({ state: 'all' }), countInboxNew()]);
    // 손볼 것이 오래돼 최근 줄 목록에서 밀려도 [담기] 할 수 있게 둘을 합침(받은 순 최신)
    const byId = new Map<string, OverhaulInboxRowView>();
    for (const r of [...todo, ...recent]) if (r.id && !byId.has(r.id)) byId.set(r.id, r);
    const rows = [...byId.values()].sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : a.receivedAt > b.receivedAt ? -1 : 0));
    const autoToday = await decorateRows(rows);
    return { ok: true, rows, newCount, readAt: new Date().toISOString(), autoOn: OVERHAUL_COLLECT_AUTO_STOCK, autoToday };
  } catch (err) {
    return failFrom(err, 'list');
  }
}

/**
 * 줄마다 보여 줄 값을 채움(④단계) — 요약 사양·기록 번호·IT재고에 넣은 때. 돌려주는 수 = 오늘(한국) 자동으로 IT재고 사양이 들어간 기기 수.
 *  · 손볼 것 줄: 원문을 **서버 안에서** 읽어 6조각 글자만 뽑음(원문은 브라우저로 안 보냄 — 기존 규칙). IT재고는 안 읽음(시트 호출 0).
 *  · 기록된 줄: 기록 표에서 번호·6조각·stock_spec_at 만 가져옴.
 * 꾸미기가 실패해도 목록은 그대로(요약·배지만 빠짐).
 */
async function decorateRows(rows: OverhaulInboxRowView[]): Promise<number> {
  try {
    const newRows = rows.filter((r) => r.state === 'new');
    if (newRows.length) {
      const texts = await readInboxTexts(newRows.map((r) => r.id));
      const byId = new Map(texts.map((t) => [t.id, t.text]));
      for (const r of newRows) {
        const text = byId.get(r.id) ?? '';
        r.needsRaw = r.problem === 'unreadable';
        if (!text) continue;
        const parsed = parseOverhaulRaw(text);
        if (parsed.readable) r.summary = summarizeOverhaul(parsed, '').slots.join('/');
      }
    }
    const specIds = [...new Set(rows.filter((r) => r.specId).map((r) => r.specId as string))];
    if (!specIds.length) return 0;
    const recs = new Map((await readOverhaulByIds(specIds)).map((r) => [r.id, r]));
    const today = kstTodayOf(Date.now());
    let autoToday = 0;
    for (const r of rows) {
      const rec = r.specId ? recs.get(r.specId) : undefined;
      if (!rec) continue;
      r.recordAssetId = rec.asset_id;
      r.summary = rec.spec_label || r.summary || '';
      r.stockSpecAt = rec.stock_spec_at;
      if (r.doneVia === 'collect' && rec.stock_spec_at && kstDateOf(rec.stock_spec_at) === today) autoToday += 1;
    }
    return autoToday;
  } catch (err) {
    console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 화면 목록 꾸미기 실패`, String((err as { code?: unknown } | null)?.code ?? 'unknown'));
    return 0;
  }
}

// ───────── ① -2 [이 번호로 저장] — 보류 줄을 그 자리에서(④단계) ─────────

/**
 * 손볼 것 한 줄을 그 자리에서 처리 — 서버가 원문을 직접 읽어 창구와 **같은 길**로 기록 + 자동 처리(lib/overhaulSpec/collectRun.ts).
 * 화면은 번호(고쳤으면)와 `번호가 맞아요`(MAC 보류만 넘김)만 보냄. 구글시트에 쓰는 칸은 사양(B) + (확인 창에서 켰을 때만) 시리얼 — 위치는 따로 📍.
 * `fixSerial` 은 **켜고 끄는 값만** — 넣을 번호는 서버가 그 기록에서 다시 가져옵니다(D20, 화면 글자를 안 믿음).
 */
export async function resolveOverhaulInbox(input: {
  id: string;
  assetId?: string;
  confirmMac?: boolean;
  by?: string;
  /** "왜 다른지" 창에서 사람이 체크한 막이(2026-12-18) — confirmMac 과 **따로** */
  overrides?: string[];
  /** 그 창이 보여 준 값 — 방금 읽은 값과 글자가 같을 때만 통함 */
  seen?: OverhaulSeenValues;
  /** "IT재고 시리얼도 이 번호로" 체크(2026-12-18 D19) — overrides 와 **따로**(뜻이 다름) */
  fixSerial?: boolean;
}): Promise<OverhaulInboxResolveResult> {
  const user = await requireUser();
  const g = await guard();
  if (g) return fail(g);
  if (!isSupabaseConfigured()) return fail(NO_DB);
  const id = parseUuid(input?.id);
  if (!id) return fail('줄을 고르지 못했어요 — 🔄 로 다시 읽어 주세요.');
  const assetId = str(input?.assetId, OVERHAUL_FIELD_MAX.asset_id + 1);
  if (assetId.length > OVERHAUL_FIELD_MAX.asset_id) return fail(ASSET_TOO_LONG);
  const overrides = parseOverhaulOverrides(input?.overrides);
  const fixSerial = input?.fixSerial === true;
  try {
    return await resolveOverhaulInboxRow({
      id,
      assetId: assetId || undefined,
      confirmMac: input?.confirmMac === true,
      by: nameOf(user, input?.by, OVERHAUL_INBOX_FIELD_MAX.done_by),
      overrides: overrides.length ? overrides : undefined,
      // 막이를 안 뚫어도(IT재고 시리얼이 빈 칸이면 막이가 없음) 시리얼을 쓰려면 본 값 확인이 있어야 함
      seen: overrides.length || fixSerial ? parseOverhaulSeen(input?.seen) : undefined,
      fixSerial,
    });
  } catch (err) {
    return failFrom(err, 'resolve');
  }
}


// ───────── ① -3 [왜 다른지 보기] — 누를 때만(목록은 IT재고를 안 읽음) ─────────

/**
 * 보류 줄 한 개의 "무엇이 어떻게 다른지" — **읽기만**(구글시트 listAllAssets 1회 + Supabase 읽기, 쓰기 0).
 * 목록(listOverhaulInbox)은 IT재고를 안 읽는 약속 그대로 — 이 액션은 사람이 단추를 누를 때만 돕니다.
 * 남의 기기(업체명이 적힌 원문)는 IT재고와 대조하지 않으므로 거절합니다(★ 불변식 F).
 */
export async function getOverhaulInboxDiff(input: { id: string; assetId?: string }): Promise<OverhaulInboxDiffResult> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  if (!isSupabaseConfigured()) return fail(NO_DB);
  const id = parseUuid(input?.id);
  if (!id) return fail('줄을 고르지 못했어요 — 🔄 로 다시 읽어 주세요.');
  const typed = str(input?.assetId, OVERHAUL_FIELD_MAX.asset_id + 1);
  if (typed.length > OVERHAUL_FIELD_MAX.asset_id) return fail(ASSET_TOO_LONG);
  try {
    const row = await readInboxRowForResolve(id);
    if (!row) return fail('그 줄을 찾지 못했어요 — 🔄 로 다시 읽어 주세요.');
    const split = splitCollectBody(row.text);
    if (!split.ok || split.blocks.length < 1) return fail('원문을 읽지 못했어요 — 이 줄은 🗑 지우고 다시 올려 주세요.');
    const block = split.blocks[0];

    const inv = await readOverhaulInventory();
    const p = prepareBlock(block, inv, typed ? { index: block.index, assetId: typed } : undefined);
    // ★ 불변식 F — 남의 기기는 IT재고와 대조하지 않음(번호가 우리 번호와 겹칠 수 있음)
    if (isForeignRecord(p)) return fail('남의 기기(업체명이 적힌 원문)는 IT재고와 대조하지 않아요.');
    if (p.find === 'read_failed') return fail('IT재고 탭을 못 읽었어요 — 1분쯤 뒤 다시 눌러 주세요.');

    const today = kstTodayOf(Date.now());
    const j = judgeDevice({
      record: {
        overhaulDate: today,
        serialRaw: p.serialRaw,
        serialAlts: p.serialAlts,
        specLabel: p.summary.specLabel,
        assetId: p.assetId,
        rawAssetId: p.block.rawAssetId,
      },
      stock: p.stock ?? null,
      // 창구와 같은 판정 — 반출 보고·자산 이력은 안 읽음(설계 §1-4)
      withdrawals: [],
      movements: [],
      today,
    });

    // 지난 오버홀 기록(② 묶음) — 이번 글(raw_hash)로 만든 기록은 빼고 가장 최근 것
    let prev: Record<string, unknown> | null = null;
    let prevDate = '';
    if (p.assetKey) {
      try {
        const rows = await readOverhaulActiveByKeys([p.assetKey]);
        const [a, b] = pickTwoLatest(rows.map((r) => ({ overhaulDate: r.overhaul_date, createdAt: r.created_at, r })));
        const pick = a && a.r.raw_hash === p.rawHash ? b : a;
        if (pick) {
          prev = pick.r as unknown as Record<string, unknown>;
          prevDate = String(pick.r.overhaul_date ?? '');
        }
      } catch (err) {
        // 지난 기록을 못 읽어도 ① 묶음은 보여 줌(② 만 빠짐)
        console.warn(`${OVERHAUL_COLLECT_LOG_TAG} 지난 기록 읽기 실패`, String((err as { code?: unknown } | null)?.code ?? 'unknown'));
      }
    }

    const specAfter = stockSpecFromRecord(p.summary.specLabel) ?? '';
    const stock = p.stock;
    const values = overhaulDiffValues({ ...p.parts, serialRaw: p.serialRaw, macAddress: p.macAddress });
    // 다름 상자·막이·시리얼 고치기·seen 은 **순수 diff.ts 한 곳**에서(네 자리가 같은 글자·같은 판정을 보게)
    const confirm = buildOverhaulConfirm({
      serial: j.serial,
      serialRaw: p.serialRaw,
      serialAlts: p.serialAlts,
      stockSerial: stock?.serialNo ?? '',
      assetId: p.assetId,
      stockSpecLabel: stock?.specLabel ?? '',
      specAfter,
      stockGubun: stock?.gubunCode ?? '',
      recordGubun: p.summary.gubun,
      values,
      prevValues: prev,
      prevDate,
      found: !!stock,
      category: stock?.category ?? p.category,
      model: stock?.model ?? '',
      location: stock?.location ?? '',
      locationStatus: j.placeCheck.locationStatus,
      reshipped: j.reshipped,
    });

    return { ok: true, row: { ...confirm, id: row.id } };
  } catch (err) {
    return failFrom(err, 'diff');
  }
}

// ───────── ② [담기] — 원문을 붙여넣기 칸으로(부품을 못 읽은 줄만 남김 — 화면이 그 줄에만 보임) ─────────

/**
 * 고른 줄의 원문을 돌려줌(사람이 누를 때, 고른 줄만 — **원문이 브라우저로 가는 유일한 길**).
 * 담기만 해서는 아무것도 저장되지 않음 — 화면에서 [미리보기] → [저장] 을 해야 기록이 됨(그 뒤 markOverhaulInboxDone).
 */
export async function takeOverhaulInbox(input: { ids: string[] }): Promise<OverhaulInboxTakeResult> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  if (!isSupabaseConfigured()) return fail(NO_DB);
  const ids = parseIds(input?.ids);
  if (!ids.length) return fail('담을 줄을 골라 주세요.');
  try {
    const rows = await readInboxTexts(ids);
    const byId = new Map(rows.map((r) => [r.id, r]));
    // 고른 차례 그대로(화면이 붙여넣기 칸에 이어 붙임)
    const items = ids
      .map((id) => byId.get(id))
      .filter((r): r is NonNullable<typeof r> => !!r && r.text.trim() !== '')
      .map((r) => ({ id: r.id, assetHint: r.assetHint, text: r.text }));
    if (!items.length) return fail('그 줄의 원문을 찾지 못했어요 — 🔄 로 다시 읽어 주세요.');
    return { ok: true, items };
  } catch (err) {
    return failFrom(err, 'take');
  }
}

// ───────── ③ 저장 성공 뒤 '기록됨' 표시 ─────────

/**
 * 화면에서 [저장]이 끝난 뒤 그 줄을 '기록됨'(done_via 'screen')으로.
 * **서버가 지문으로 다시 확인** — 줄의 raw_hash 와 같은 **취소 안 된** 기록이 실제로 있을 때만 바꿈(없으면 그냥 건너뜀).
 * 동시 수정은 방금 읽은 updated_at 글자 그대로 — 그 사이 누가 손댔거나 목록에서 밀린 줄은 skipped(손볼 것으로 남음).
 */
export async function markOverhaulInboxDone(input: { ids: string[]; by?: string }): Promise<OverhaulInboxMarkResult> {
  const user = await requireUser();
  const g = await guard();
  if (g) return fail(g);
  if (!isSupabaseConfigured()) return fail(NO_DB);
  const ids = parseIds(input?.ids);
  if (!ids.length) return { ok: true, done: 0, skipped: 0 };
  const by = nameOf(user, input?.by, OVERHAUL_INBOX_FIELD_MAX.done_by);
  try {
    // 원문도 같이 오지만 **서버 안에서만** 씀 — 여기서는 지문(raw_hash)만 봄
    const [taken, todo] = await Promise.all([readInboxTexts(ids), listInbox({ state: 'new' })]);
    const hashById = new Map(taken.map((r) => [r.id, r.rawHash]));
    const hashes = [...new Set(taken.map((r) => r.rawHash).filter(Boolean))];
    if (!hashes.length) return { ok: true, done: 0, skipped: ids.length };

    const live = new Map<string, string>(); // 지문 → 살아 있는 기록 id
    for (const r of await readOverhaulIdsByRawHash(hashes)) {
      if (r.voided_at || !r.raw_hash || live.has(r.raw_hash)) continue;
      live.set(r.raw_hash, r.id);
    }
    const seenAt = new Map(todo.map((r) => [r.id, r.updatedAt]));

    let done = 0;
    let skipped = 0;
    for (const id of ids) {
      const hash = hashById.get(id) ?? '';
      const specId = hash ? live.get(hash) : undefined;
      const expectUpdatedAt = seenAt.get(id);
      if (!specId || !expectUpdatedAt) {
        skipped += 1;
        continue;
      }
      if ((await markInboxDoneByScreen({ id, specId, by, expectUpdatedAt })) === 'ok') done += 1;
      else skipped += 1;
    }
    return { ok: true, done, skipped };
  } catch (err) {
    return failFrom(err, 'mark');
  }
}

// ───────── ④ [🗑 지우기] = 보관(진짜 삭제 없음) ─────────

/** 받은 원문 줄을 치움(state 'void') — 손볼 것·기록됨 둘 다. 저장된 기록(it_overhaul_specs)은 안 건드림. 같은 글이 다시 올라와도 창구가 **안 받음**(2026-12-17) */
export async function voidOverhaulInbox(input: { ids: string[]; by?: string }): Promise<OverhaulInboxVoidResult> {
  const user = await requireUser();
  const g = await guard();
  if (g) return fail(g);
  if (!isSupabaseConfigured()) return fail(NO_DB);
  const ids = parseIds(input?.ids);
  if (!ids.length) return fail('치울 줄을 골라 주세요.');
  try {
    const voided = await voidInboxRows({ ids, by: nameOf(user, input?.by, OVERHAUL_INBOX_FIELD_MAX.voided_by) });
    return { ok: true, voided };
  } catch (err) {
    return failFrom(err, 'void');
  }
}

/**
 * [↩ 되살리기] — 치운(state 'void') 줄을 다시 목록으로. 잘못 치웠을 때 되돌리는 길입니다.
 * 기록이 됐던 줄은 '기록됨'으로, 그 밖은 '손볼 것'으로 돌아갑니다. 저장된 기록(it_overhaul_specs)은 건드리지 않습니다.
 * 되살리면 같은 글이 CMD 로 다시 올라올 때 **또 받습니다**(치운 줄은 안 받음 — 2026-12-17).
 */
export async function restoreOverhaulInbox(input: { ids: string[] }): Promise<OverhaulInboxRestoreResult> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  if (!isSupabaseConfigured()) return fail(NO_DB);
  const ids = parseIds(input?.ids);
  if (!ids.length) return fail('되살릴 줄을 골라 주세요.');
  try {
    const restored = await restoreInboxRows({ ids });
    return { ok: true, restored };
  } catch (err) {
    return failFrom(err, 'restore');
  }
}
