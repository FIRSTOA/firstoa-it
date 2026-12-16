'use server';

/**
 * 입고 등록 전 "입고대기에 같은 기기가 있나" 읽기 — 설계 docs/tasks/2026-12-17-receiving-duplicate-check.md(§0-답 우선).
 * async 함수만 export('use server') — 판정·상수·타입은 lib/receivingDuplicate.ts.
 *
 * 지킬 것(설계 §8 S3·S5·S6·S8·S9)
 *  - **읽기만** — 쓰기 0 · 구글시트 0 · 네이버·카톡 0 · `revalidatePath` 0. 폴링 없음([저장] 누를 때 한 번).
 *  - 화면 값을 안 믿음: 후보는 서버가 다시 정리·묶고, 판정은 **서버가 읽은 DB 줄**로만.
 *  - 화면 `entries` 는 1000줄에서 잘려 있어 근거로 못 씀 → 여기서 `입고대기` 줄만 따로, **필요한 칸만**, 페이지로 끝까지 읽음.
 *  - 브라우저로 가는 칸은 lib/receivingDuplicate.ts `DupRow` 열두 칸뿐 — **매입가·구입처(purchase_url)·담당자·비고는 안 보냄**.
 *  - 로그는 `[receiving-dup] code= 건수= ms=` 만(모델명·발주처·자산번호 금지).
 *  - 읽기가 실패해도 **등록을 막지 않음** — 화면이 주황 안내만 띄우고 그대로 등록(S6).
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { rowToReceiving, isMissingSpecLabelColumn, type ReceivingEntry, type ReceivingRow } from '@/lib/receiving';
import {
  buildDupCandidates,
  canMatchByModel,
  DUP_CANDIDATE_MAX,
  groupDuplicates,
  type DupGroup,
  type DupInput,
  type DupRow,
} from '@/lib/receivingDuplicate';
import { createAdminClient, isSupabaseConfigured, RECEIVING_TABLE } from '@/lib/supabase/server';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';

const LOG = '[receiving-dup]';
const PENDING = '입고대기';

/** DupRow 로 가는 칸만 — `select('*')` 금지(매입가·발주처·비고가 따라옴, 1000줄 잘림도 아래에서 페이지로) */
const DUP_COLS = 'id,seq,kind,category,brand,model,asset_id,serial_number,quantity,created_at';

/** 입고완료 창에 넘길 줄 — ReceivingRow 전체(spec_label 은 칸이 없을 수 있어 따로) */
const FULL_COLS_NEW =
  'id,seq,kind,status,category,brand,model,cpu,spec,ram,storage,screen,vendor,purchase_price,purchase_url,expected_date,manager,notes,asset_id,serial_number,location,quantity,completed_at,created_at,calendar_event_id,spec_label';
const FULL_COLS_OLD =
  'id,seq,kind,status,category,brand,model,cpu,spec,ram,storage,screen,vendor,purchase_price,purchase_url,expected_date,manager,notes,asset_id,serial_number,location,quantity,completed_at,created_at,calendar_event_id';

/** 글자 한도 — 화면이 보낸 값이 길어도 질의가 커지지 않게 */
const LIMITS = { kind: 20, category: 20, brand: 40, model: 120, assetId: 40, serialNumber: 80 } as const;
/** `.in('category', …)` 에 넣는 값 수(품목은 다섯 가지뿐) */
const IN_MAX = 60;
/** `.in('asset_id'|'serial_number', …)` 에 넣는 값 수 — 후보 50개 × 대/소문자 변형 3 = 150 이라 넉넉하게 */
const ID_IN_MAX = 200;
/** 1000줄씩 몇 쪽까지 — 이보다 많으면 truncated(실제로는 입고대기가 이만큼 쌓이지 않음) */
const MAX_PAGES = 20;
/** 입고완료 창을 한 번에 여는 줄 수 */
const COMPLETE_IDS_MAX = 20;

type Raw = {
  id: string;
  seq: number | null;
  kind: string | null;
  category: string | null;
  brand: string | null;
  model: string | null;
  asset_id: string | null;
  serial_number: string | null;
  quantity: number | null;
  created_at: string | null;
};

export type DupFindResult = { ok: true; groups: DupGroup[]; truncated: boolean } | { ok: false; error: string };

export type DupCompleteLoadResult =
  | { ok: true; entries: ReceivingEntry[]; skipped: number }
  | { ok: false; error: string };

const MSG_FAIL = '입고대기에 같은 모델이 있는지 확인하지 못했어요.';
const MSG_NOT_SAME_SITE = '이 앱 화면에서만 할 수 있어요.';

async function guard(): Promise<string | null> {
  const h = await headers();
  return isSameSiteRequest(h) ? null : MSG_NOT_SAME_SITE;
}

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/** 화면이 보낸 후보 → 서버가 다시 정리한 후보(열쇠·묶기는 순수 함수가) */
function cleanInputs(raw: unknown): DupInput[] {
  if (!Array.isArray(raw)) return [];
  const out: DupInput[] = [];
  for (const v of raw.slice(0, DUP_CANDIDATE_MAX * 20)) {
    if (!v || typeof v !== 'object') continue;
    const o = v as Record<string, unknown>;
    out.push({
      kind: str(o.kind, LIMITS.kind),
      category: str(o.category, LIMITS.category),
      brand: str(o.brand, LIMITS.brand),
      model: str(o.model, LIMITS.model),
      assetId: str(o.assetId, LIMITS.assetId),
      serialNumber: str(o.serialNumber, LIMITS.serialNumber),
    });
  }
  return out;
}

/** 대소문자가 섞여 저장됐을 수 있어 그대로·대문자·소문자를 같이 찾음(판정은 순수 함수가 다시 함) */
function variants(values: readonly string[]): string[] {
  const set = new Set<string>();
  for (const v of values) {
    const t = v.trim();
    if (!t) continue;
    set.add(t);
    set.add(t.toUpperCase());
    set.add(t.toLowerCase());
  }
  return Array.from(set).slice(0, ID_IN_MAX);
}

function toDupRow(r: Raw): DupRow {
  return {
    id: r.id,
    seq: r.seq ?? 0,
    kind: r.kind ?? '',
    category: r.category ?? '',
    brand: r.brand ?? '',
    model: r.model ?? '',
    assetId: r.asset_id ?? '',
    serialNumber: r.serial_number ?? '',
    quantity: r.quantity ?? 1,
    createdAt: r.created_at ?? '',
  };
}

type Client = ReturnType<typeof createAdminClient>;
type PendingRead = { rows: Raw[]; truncated: boolean; error: { code?: string | null } | null };

/**
 * `입고대기` 줄을 한 칸 조건으로 **페이지로 끝까지**(Supabase 는 한 번에 1000줄) — CLAUDE.md 속도 절.
 * 실패하면 예외 없이 { rows, truncated, error } 로 돌려줌.
 */
async function readPending(supabase: Client, column: 'category' | 'asset_id' | 'serial_number', values: string[]): Promise<PendingRead> {
  const rows: Raw[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * 1000;
    const { data, error } = await supabase
      .from(RECEIVING_TABLE)
      .select(DUP_COLS)
      .eq('status', PENDING)
      .in(column, values)
      .order('created_at', { ascending: false })
      .order('seq', { ascending: false })
      .range(from, from + 999);
    if (error) return { rows, truncated: false, error };
    const got = (data ?? []) as unknown as Raw[];
    rows.push(...got);
    if (got.length < 1000) return { rows, truncated: false, error: null };
  }
  return { rows, truncated: true, error: null };
}

/**
 * 등록하려는 줄들과 겹치는 `입고대기` 줄 찾기 — **읽기만**.
 *  질의 최대 3번(같은 품목 / 같은 자산번호 / 같은 시리얼) → 줄을 id 로 합쳐 순수 함수가 판정.
 *  실패해도 화면은 등록을 이어 감(여기서는 ok:false 만 돌려줌).
 */
export async function findPendingDuplicates(candidates: unknown): Promise<DupFindResult> {
  await requireUser();
  const bad = await guard();
  if (bad) return { ok: false, error: bad };
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_FAIL };

  const started = Date.now();
  const cands = buildDupCandidates(cleanInputs(candidates));
  if (cands.length === 0) return { ok: true, groups: [], truncated: false };

  const categories = Array.from(new Set(cands.filter(canMatchByModel).map((c) => c.category))).slice(0, IN_MAX);
  const assetIds = variants(cands.map((c) => c.assetId));
  const serials = variants(cands.map((c) => c.serialNumber).filter((s) => s.length >= 6));

  if (categories.length === 0 && assetIds.length === 0 && serials.length === 0) {
    return { ok: true, groups: [], truncated: false };
  }

  const supabase = createAdminClient();
  const byId = new Map<string, Raw>();
  let truncated = false;
  try {
    const reads: PendingRead[] = [];
    if (categories.length > 0) reads.push(await readPending(supabase, 'category', categories));
    if (assetIds.length > 0) reads.push(await readPending(supabase, 'asset_id', assetIds));
    if (serials.length > 0) reads.push(await readPending(supabase, 'serial_number', serials));
    for (const r of reads) {
      if (r.error) {
        console.error(`${LOG} code=${r.error.code ?? 'db_error'} ms=${Date.now() - started}`);
        return { ok: false, error: MSG_FAIL };
      }
      if (r.truncated) truncated = true;
      for (const row of r.rows) if (row?.id) byId.set(row.id, row);
    }
  } catch (err) {
    console.error(`${LOG} code=${(err as { code?: string } | null)?.code ?? 'throw'} ms=${Date.now() - started}`);
    return { ok: false, error: MSG_FAIL };
  }

  const groups = groupDuplicates(cands, Array.from(byId.values()).map(toDupRow));
  console.log(`${LOG} code=ok 건수=${groups.length}/${byId.size} ms=${Date.now() - started}`);
  return { ok: true, groups, truncated };
}

/**
 * 고른 입고대기 줄을 **입고완료 창에 넘기려고** 다시 읽음 — 그때도 `입고대기`인 줄만(S3).
 * 재고(구글시트)에 넣는 길은 여전히 `입고완료 처리` 하나뿐 — 여기서는 **아무것도 쓰지 않습니다**.
 */
export async function loadReceivingEntriesForComplete(ids: unknown): Promise<DupCompleteLoadResult> {
  await requireUser();
  const bad = await guard();
  if (bad) return { ok: false, error: bad };
  if (!isSupabaseConfigured()) return { ok: false, error: '입고 줄을 읽지 못했어요.' };

  const want = Array.isArray(ids)
    ? Array.from(new Set(ids.map((v) => parseUuid(v)).filter((v): v is string => v !== null))).slice(0, COMPLETE_IDS_MAX)
    : [];
  if (want.length === 0) return { ok: false, error: '고른 줄이 없어요.' };

  const started = Date.now();
  const supabase = createAdminClient();
  const read = async (cols: string) =>
    supabase.from(RECEIVING_TABLE).select(cols).eq('status', PENDING).in('id', want).order('seq', { ascending: true });

  try {
    let res = await read(FULL_COLS_NEW);
    if (isMissingSpecLabelColumn(res.error)) res = await read(FULL_COLS_OLD);
    if (res.error) {
      console.error(`${LOG} code=${res.error.code ?? 'db_error'} ms=${Date.now() - started}`);
      return { ok: false, error: '입고 줄을 읽지 못했어요 — 잠시 뒤 다시 해 주세요.' };
    }
    const rows = (res.data ?? []) as unknown as ReceivingRow[];
    const entries = rows.map(rowToReceiving);
    console.log(`${LOG} code=complete 건수=${entries.length}/${want.length} ms=${Date.now() - started}`);
    return { ok: true, entries, skipped: want.length - entries.length };
  } catch (err) {
    console.error(`${LOG} code=${(err as { code?: string } | null)?.code ?? 'throw'} ms=${Date.now() - started}`);
    return { ok: false, error: '입고 줄을 읽지 못했어요 — 잠시 뒤 다시 해 주세요.' };
  }
}
