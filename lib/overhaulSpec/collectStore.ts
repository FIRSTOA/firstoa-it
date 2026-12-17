import 'server-only';
/**
 * 받은 원문함 표(it_overhaul_inbox — SQL 47, supabase/overhaul_specs_schema.sql 블록 D)를 읽고 쓰는 **유일한 곳**
 * (설계 docs/tasks/2026-12-15-overhaul-collect.md §3 — rawStore.ts 와 같은 규칙).
 *
 * raw_text 는 **올라온 원문의 유일한 사본**(오버홀 PC 에는 파일을 안 남김)이고 컴퓨터·사용자 이름이 섞일 수 있음 →
 *   · 목록 select 에 raw_text 를 **적지 말 것**(그래서 text_chars 칸이 따로 있음). 원문이 브라우저로 가는 길은 readInboxTexts([담기]) 하나.
 *   · 로그·응답·오류 문구에 원문·호스트네임·자산번호를 넣지 말 것 — Supabase 오류는 **code 만**(details 에 줄 값이 통째로 들어감).
 * 표 없음 판정은 42P01/PGRST205 **만**(권한 오류를 "없음"으로 보지 말 것) → 창구 503 no_table · 화면 "SQL 먼저".
 * 진짜 삭제 없음 — 치우기는 state 'void'(delete 를 쓰는 함수를 만들지 말 것).
 * **치운 줄은 같은 글이 다시 올라와도 되살리지 않습니다**(2026-12-17 사용자 결정 — 되살리는 코드를 다시 만들지 말 것).
 * 쓰는 곳: 창구 lib/overhaulSpec/collectRun.ts · 화면 액션 app/overhaul/inboxActions.ts(C5).
 * 로그 = `[overhaul-collect] store …` + 단계·code·건수만.
 */
import { createAdminClient, OVERHAUL_INBOX_TABLE } from '@/lib/supabase/server';
import {
  OVERHAUL_COLLECT_LIST_MAX,
  OVERHAUL_COLLECT_LOG_TAG,
  OVERHAUL_INBOX_FIELD_MAX,
  OVERHAUL_INBOX_VIA_CMD,
  type OverhaulCollectCharset,
  type OverhaulInboxDoneVia,
  type OverhaulInboxProblem,
  type OverhaulInboxRawFormat,
  type OverhaulInboxState,
} from './config';
import type { OverhaulInboxRowView } from './types';

const T = OVERHAUL_INBOX_TABLE;
const ID_CHUNK = 100;

/** 목록·창구가 읽는 칸 — **raw_text 없음**(원문은 readInboxTexts 만) */
const LIST_COLS = 'id,received_at,state,problem,asset_hint,text_chars,raw_format,charset,via,spec_id,done_via,done_at,done_by,updated_at';
/** 창구가 담은 뒤 줄을 갱신할 때 필요한 최소 칸 */
const KEY_COLS = 'id,raw_hash,state,problem,spec_id,updated_at';

type PgErr = { code?: string | null; message?: string | null } | null | undefined;

/** 받은 원문함 오류 — message 는 쉬운 말(값 없음), code 는 DB code 만 */
export class OverhaulInboxError extends Error {
  readonly code: string;
  readonly missingTable: boolean;
  constructor(code: string, message: string, missingTable = false) {
    super(message);
    this.name = 'OverhaulInboxError';
    this.code = code;
    this.missingTable = missingTable;
  }
}

export function isOverhaulInboxError(err: unknown): err is OverhaulInboxError {
  return err instanceof OverhaulInboxError || (err instanceof Error && err.name === 'OverhaulInboxError' && 'code' in err);
}

/** 표가 아직 없음(SQL 47 전) — 42P01·PGRST205 만. 권한 오류 등은 오류로 */
export function isMissingInboxTable(err: PgErr): boolean {
  return err?.code === '42P01' || err?.code === 'PGRST205';
}

export const OVERHAUL_INBOX_MISSING_TABLE_MESSAGE =
  'CMD 로 받은 원문함 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/overhaul_specs_schema.sql 블록 D(순서표 47번)를 먼저 실행해 주세요.';

function inboxFail(step: string, err: PgErr): OverhaulInboxError {
  const code = String(err?.code ?? 'unknown');
  if (isMissingInboxTable(err)) {
    console.warn(`${OVERHAUL_COLLECT_LOG_TAG} store ${step} — 표 없음(SQL 47 전)`, code);
    return new OverhaulInboxError(code, OVERHAUL_INBOX_MISSING_TABLE_MESSAGE, true);
  }
  console.warn(`${OVERHAUL_COLLECT_LOG_TAG} store ${step} 실패`, code);
  return new OverhaulInboxError(code, `받은 원문함을 ${step === 'read' ? '읽지' : '저장하지'} 못했어요(${code}) — 잠시 뒤 다시 해 주세요.`);
}

const nowIso = () => new Date().toISOString();
const cut = (v: unknown, max: number) => String(v ?? '').slice(0, max);

// ───────── 줄 모양 ─────────

/** 창구가 쓰는 한 줄(원문 글자 없음 — 지문·상태만) */
export type InboxRow = {
  id: string;
  rawHash: string;
  state: OverhaulInboxState;
  problem: string;
  specId: string | null;
  updatedAt: string;
};

/** 담을 한 줄(원문 포함 — 서버 안에서만) */
export type InboxInsertItem = {
  rawHash: string;
  /** 정리한 원문(1~20,000자 — 넘으면 담지 못함: DB 검사) */
  rawText: string;
  textChars: number;
  rawFormat: OverhaulInboxRawFormat;
  assetHint: string;
  charset: OverhaulCollectCharset;
  batchIndex: number;
};

function rowOf(r: Record<string, unknown>): InboxRow {
  return {
    id: String(r.id ?? ''),
    rawHash: String(r.raw_hash ?? ''),
    state: String(r.state ?? 'new') as OverhaulInboxState,
    problem: String(r.problem ?? ''),
    specId: r.spec_id == null ? null : String(r.spec_id),
    updatedAt: String(r.updated_at ?? ''),
  };
}

function viewOf(r: Record<string, unknown>): OverhaulInboxRowView {
  return {
    id: String(r.id ?? ''),
    receivedAt: String(r.received_at ?? ''),
    state: String(r.state ?? 'new') as OverhaulInboxState,
    problem: String(r.problem ?? '') as OverhaulInboxProblem | '',
    assetHint: String(r.asset_hint ?? ''),
    textChars: Number(r.text_chars ?? 0),
    rawFormat: String(r.raw_format ?? 'new') as OverhaulInboxRawFormat,
    charset: String(r.charset ?? 'utf-8') as OverhaulCollectCharset,
    via: String(r.via ?? ''),
    specId: r.spec_id == null ? null : String(r.spec_id),
    doneVia: String(r.done_via ?? '') as OverhaulInboxDoneVia,
    doneAt: r.done_at == null ? null : String(r.done_at),
    doneBy: String(r.done_by ?? ''),
    updatedAt: String(r.updated_at ?? ''),
  };
}

// ───────── 폭주 막기(§2-3 7) ─────────

/** 손볼 것(state 'new') 건수 — count head(줄을 안 읽음) */
export async function countInboxNew(): Promise<number> {
  const { count, error } = await createAdminClient().from(T).select('id', { count: 'exact', head: true }).eq('state', 'new');
  if (error) throw inboxFail('read', error);
  return count ?? 0;
}

/** sinceIso 뒤에 받은 줄 수 — count head */
export async function countInboxRecent(sinceIso: string): Promise<number> {
  const { count, error } = await createAdminClient().from(T).select('id', { count: 'exact', head: true }).gte('received_at', sinceIso);
  if (error) throw inboxFail('read', error);
  return count ?? 0;
}

// ───────── ① 담기(§2-3 8) ─────────

export type InboxInsertResult = {
  /** 지문 → 지금 줄(새로 담은 것·이미 있던 것 전부) */
  rows: Map<string, InboxRow>;
  inserted: number;
  /** 치운(void) 줄이라 **안 받은** 것 — 되살리지 않음(2026-12-17 사용자 "받은 사양중 지운건 다시 표시안되게") */
  voided: number;
  /** 이미 있던 줄(치운 줄 빼고) */
  existing: number;
};

async function readByHashes(hashes: readonly string[]): Promise<Map<string, InboxRow>> {
  const out = new Map<string, InboxRow>();
  const list = [...new Set(hashes.filter(Boolean))];
  if (!list.length) return out;
  const supabase = createAdminClient();
  for (let i = 0; i < list.length; i += ID_CHUNK) {
    const { data, error } = await supabase.from(T).select(KEY_COLS).in('raw_hash', list.slice(i, i + ID_CHUNK));
    if (error) throw inboxFail('read', error);
    for (const r of (data ?? []) as Record<string, unknown>[]) {
      const row = rowOf(r);
      out.set(row.rawHash, row);
    }
  }
  return out;
}

/**
 * 받은 원문 담기 — **지문으로 먼저 걸러** 새 것만 insert(묶음, 23505 가 나면 한 줄씩 다시).
 * 이미 있는 줄은 **그대로 두고** 돌려줌(창구가 상태를 보고 '이미 받음'·'치움'으로 알림).
 * **치운(void) 줄은 되살리지 않습니다**(2026-12-17 사용자 "받은 사양중 지운건 다시 표시안되게 해주고") —
 *   같은 글이 다시 올라와도 'void' 그대로라 기록도 안 만들어지고 목록에도 안 뜹니다(검은 창에만 "치운 글이라 안 받았어요").
 *   잘못 치운 줄을 다시 받으려면 그 줄을 'new' 로 되돌리는 길이 따로 있어야 합니다(지금은 없음 — 화면 '받은 것 전부'에 '치움'으로 남아 있음).
 */
export async function insertInboxRows(batchId: string, items: readonly InboxInsertItem[]): Promise<InboxInsertResult> {
  const rows = new Map<string, InboxRow>();
  if (!items.length) return { rows, inserted: 0, voided: 0, existing: 0 };

  const existing = await readByHashes(items.map((it) => it.rawHash));
  let voided = 0;
  for (const [hash, row] of existing) {
    if (row.state === 'void') voided += 1;
    rows.set(hash, row);
  }

  const fresh = items.filter((it) => !existing.has(it.rawHash));
  if (!fresh.length) return { rows, inserted: 0, voided, existing: existing.size - voided };

  const payload = fresh.map((it) => ({
    batch_id: batchId,
    batch_index: it.batchIndex,
    raw_text: it.rawText,
    raw_hash: it.rawHash,
    text_chars: it.textChars,
    raw_format: it.rawFormat,
    asset_hint: cut(it.assetHint, OVERHAUL_INBOX_FIELD_MAX.asset_hint),
    charset: it.charset,
    via: OVERHAUL_INBOX_VIA_CMD,
  }));

  const supabase = createAdminClient();
  let inserted = 0;
  const { data, error } = await supabase.from(T).insert(payload).select(KEY_COLS);
  if (error) {
    if (error.code !== '23505') throw inboxFail('insert', error);
    // 그 사이 같은 글이 들어옴 — 묶음은 통째로 안 들어갔으니 한 줄씩 다시(블록 D 머리 주석의 약속)
    console.warn(`${OVERHAUL_COLLECT_LOG_TAG} store insert 23505 → 한 줄씩`, payload.length);
    for (const one of payload) {
      const res = await supabase.from(T).insert(one).select(KEY_COLS).maybeSingle();
      if (res.error) {
        if (res.error.code === '23505') continue; // 그 줄은 아래에서 다시 읽음
        throw inboxFail('insert', res.error);
      }
      if (res.data) {
        const row = rowOf(res.data as Record<string, unknown>);
        rows.set(row.rawHash, row);
        inserted += 1;
      }
    }
    for (const [hash, row] of await readByHashes(fresh.map((it) => it.rawHash))) if (!rows.has(hash)) rows.set(hash, row);
    return { rows, inserted, voided, existing: existing.size - voided };
  }
  for (const r of (data ?? []) as Record<string, unknown>[]) {
    const row = rowOf(r);
    rows.set(row.rawHash, row);
    inserted += 1;
  }
  return { rows, inserted, voided, existing: existing.size - voided };
}

// ───────── ③ 담은 줄 갱신(§2-3 10) ─────────

/** 기록이 됐으면 done(+ spec_id·done_at·done_via), 아니면 new + 이유 코드 */
export type InboxFinish =
  | { id: string; done: true; specId: string | null }
  | { id: string; done: false; problem: OverhaulInboxProblem };

/**
 * 창구가 담은 줄 마무리. **'done' 으로 바꿀 때 problem 도 같은 update 에서 비움**(블록 D 약속 — DB 가 안 막음).
 * 내가 담은(또는 되살린) 줄만 건드리도록 `state = 'new'` 조건(그 사이 사람이 화면에서 처리했으면 그대로 둠).
 * 한 줄 실패는 로그만(이미 기록은 만들어졌고, 다음에 같은 글이 올라오면 다시 맞춰짐).
 */
export async function finishInboxRows(items: readonly InboxFinish[]): Promise<{ done: number; pending: number; failed: number }> {
  let done = 0;
  let pending = 0;
  let failed = 0;
  if (!items.length) return { done, pending, failed };
  const supabase = createAdminClient();
  for (const it of items) {
    const patch = it.done
      ? { state: 'done', problem: '', spec_id: it.specId, done_via: 'collect' as OverhaulInboxDoneVia, done_at: nowIso(), done_by: '' }
      : { state: 'new', problem: it.problem };
    const { error } = await supabase.from(T).update(patch).eq('id', it.id).eq('state', 'new');
    if (error) {
      failed += 1;
      console.warn(`${OVERHAUL_COLLECT_LOG_TAG} store finish 실패`, String(error.code ?? 'unknown'));
      continue;
    }
    if (it.done) done += 1;
    else pending += 1;
  }
  return { done, pending, failed };
}

// ───────── 화면(C5 — app/overhaul/inboxActions.ts) ─────────

/** 목록 — **raw_text 를 읽지 않음**. state 'all' 이면 전부(받은 순 최신) */
export async function listInbox(opts: { state?: OverhaulInboxState | 'all'; limit?: number } = {}): Promise<OverhaulInboxRowView[]> {
  const limit = Math.max(1, Math.min(OVERHAUL_COLLECT_LIST_MAX, Math.floor(opts.limit ?? OVERHAUL_COLLECT_LIST_MAX)));
  let q = createAdminClient().from(T).select(LIST_COLS);
  if (opts.state && opts.state !== 'all') q = q.eq('state', opts.state);
  const { data, error } = await q.order('received_at', { ascending: false }).limit(limit);
  if (error) throw inboxFail('read', error);
  return ((data ?? []) as Record<string, unknown>[]).map(viewOf);
}

/** [담기] — 고른 줄의 원문(사람이 누를 때만, 고른 줄만). 원문이 브라우저로 가는 유일한 길 */
export async function readInboxTexts(ids: readonly string[]): Promise<{ id: string; assetHint: string; rawHash: string; text: string }[]> {
  const list = [...new Set(ids.filter(Boolean))].slice(0, 40);
  if (!list.length) return [];
  const { data, error } = await createAdminClient().from(T).select('id,asset_hint,raw_hash,raw_text').in('id', list);
  if (error) throw inboxFail('read', error);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id ?? ''),
    assetHint: String(r.asset_hint ?? ''),
    rawHash: String(r.raw_hash ?? ''),
    text: String(r.raw_text ?? ''),
  }));
}

/**
 * 사람이 화면에서 [저장]한 뒤 줄을 '기록됨'으로(done_via 'screen').
 * 부르는 쪽이 **지문으로 그 기록이 정말 있는지 확인한 뒤**에만 부를 것. 동시 수정은 DB 가 준 updated_at 글자 그대로.
 */
export async function markInboxDoneByScreen(input: {
  id: string;
  specId: string | null;
  by: string;
  expectUpdatedAt: string;
}): Promise<'ok' | 'conflict'> {
  const { data, error } = await createAdminClient()
    .from(T)
    .update({
      state: 'done',
      problem: '',
      spec_id: input.specId,
      done_via: 'screen' as OverhaulInboxDoneVia,
      done_at: nowIso(),
      done_by: cut(input.by, OVERHAUL_INBOX_FIELD_MAX.done_by),
    })
    .eq('id', input.id)
    .eq('updated_at', input.expectUpdatedAt)
    .select('id')
    .maybeSingle();
  if (error) throw inboxFail('update', error);
  return data ? 'ok' : 'conflict';
}

/**
 * [🗑 지우기] = 보관(state 'void') — **손볼 것·기록됨 둘 다**(2026-12-16 사용자 "지우개 없어" — 받은 것 전부 목록을 정리하려고).
 * 기록 표(it_overhaul_specs)는 **안 건드림** — 치우는 것은 받은 원문함 줄뿐이고 원문(raw_text)도 그대로 남음. 진짜 삭제 없음.
 * 치운 줄에 같은 글이 다시 올라와도 **안 받습니다**(2026-12-17 — 창구가 'void' 그대로 두고 검은 창에만 알림, insertInboxRows).
 */
export async function voidInboxRows(input: { ids: readonly string[]; by: string }): Promise<number> {
  const list = [...new Set(input.ids.filter(Boolean))].slice(0, 40);
  if (!list.length) return 0;
  const { data, error } = await createAdminClient()
    .from(T)
    .update({ state: 'void', voided_at: nowIso(), voided_by: cut(input.by, OVERHAUL_INBOX_FIELD_MAX.voided_by) })
    .in('id', list)
    .in('state', ['new', 'done'])
    .select('id');
  if (error) throw inboxFail('update', error);
  return ((data ?? []) as unknown[]).length;
}

/**
 * [↩ 되살리기] — 치운(state 'void') 줄을 다시 목록으로.
 * 기록이 됐던 줄(done_at·done_via 가 있음)은 'done' 으로, 그 밖은 'new' 로 돌아갑니다(DB 검사 it_overhaul_inbox_done_shape).
 * `voided_at`·`voided_by` 는 **지우지 않고 남깁니다**(언제 누가 치웠는지 기록 — 표 주석).
 * 되살리면 같은 글이 창구로 다시 올라올 때 **또 받습니다**(insertInboxRows 는 'void' 만 막음).
 */
export async function restoreInboxRows(input: { ids: readonly string[] }): Promise<number> {
  const list = [...new Set(input.ids.filter(Boolean))].slice(0, 40);
  if (!list.length) return 0;
  const db = createAdminClient();
  // ① 기록이 됐던 줄 → 'done'(done_at·done_via 가 둘 다 있어야 DB 검사를 통과)
  const back = await db
    .from(T)
    .update({ state: 'done' })
    .in('id', list)
    .eq('state', 'void')
    .not('done_at', 'is', null)
    .neq('done_via', '')
    .select('id');
  if (back.error) throw inboxFail('update', back.error);
  // ② 남은 치운 줄 → 'new'(손볼 것). problem 은 치울 때 그대로 뒀으므로 이유가 다시 보입니다
  const fresh = await db.from(T).update({ state: 'new' }).in('id', list).eq('state', 'void').select('id');
  if (fresh.error) throw inboxFail('update', fresh.error);
  return ((back.data ?? []) as unknown[]).length + ((fresh.data ?? []) as unknown[]).length;
}

/**
 * 화면 [이 번호로 저장](④단계) — 한 줄의 원문·상태를 **서버 안에서** 읽음(collectRun.resolveOverhaulInboxRow 만 부름).
 * 원문은 브라우저로 안 나감 — 부른 쪽이 기록을 만드는 데만 씀. 없으면 null.
 */
export async function readInboxRowForResolve(
  id: string,
): Promise<{ id: string; state: OverhaulInboxState; rawHash: string; text: string; assetHint: string; problem: string; updatedAt: string } | null> {
  if (!id) return null;
  const { data, error } = await createAdminClient()
    .from(T)
    .select('id,state,raw_hash,raw_text,asset_hint,problem,updated_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw inboxFail('read', error);
  if (!data) return null;
  const r = data as Record<string, unknown>;
  return {
    id: String(r.id ?? ''),
    state: String(r.state ?? 'new') as OverhaulInboxState,
    rawHash: String(r.raw_hash ?? ''),
    text: String(r.raw_text ?? ''),
    assetHint: String(r.asset_hint ?? ''),
    problem: String(r.problem ?? ''),
    updatedAt: String(r.updated_at ?? ''),
  };
}
