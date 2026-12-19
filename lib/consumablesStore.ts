import 'server-only';
/**
 * 소모품 가격표 — 앱 DB 두 표(it_consumables · it_consumables_settings, SQL 순서표 68번)를 읽고 쓰는 **유일한 곳**.
 * 다른 파일에서 이 표에 직접 쓰지 말 것. 규칙(SQL 머리 주석과 같음):
 * - 진짜 삭제 없음 — 지우기 = deleted_at + deleted_by 표시(되살리기는 두 칸을 같은 update 에서 비움). 목록은 deleted_at is null.
 * - 차례 = order by sort_no, created_at, id (sort_no 는 10 단위, 유일 아님).
 * - 동시 수정 = DB 가 준 updated_at 글자 그대로 .eq (JS Date 로 바꾸지 않음).
 * - 표 없음 판정은 42P01 / PGRST205 만. Supabase 오류는 **code 만** 로그·화면에(23505·23514 의 details 에 줄 값이 들어옴).
 * - 마진은 저장하지 않음 — 두 단가로 늘 계산(lib/consumablesMargin.ts). 금액은 정수 원, 안 적음은 null.
 */
import { createAdminClient } from '@/lib/supabase/server';
import type { ConsumableInput, ConsumableItem } from '@/lib/consumables';
import { CONSUMABLE_LIMITS, formatWon, joinInternetPrice, parseWon, splitInternetPrice } from '@/lib/consumablesFormat';
import { marginText, parseMargin, sellFromMargin } from '@/lib/consumablesMargin';

const TABLE = 'it_consumables';
const SETTINGS = 'it_consumables_settings';
const COLS = 'id,gubun,spec,vendor,item,model,maker,note,buy_price,sell_price,net_price,net_price_source,updated_at';
const SORT_STEP = 10;

type DbRow = {
  id: string;
  gubun: string;
  spec: string;
  vendor: string;
  item: string;
  model: string;
  maker: string;
  note: string;
  buy_price: number | null;
  sell_price: number | null;
  net_price: number | null;
  net_price_source: string;
  updated_at: string;
};

export type StoreFail = { ok: false; code: 'no_table' | 'conflict' | 'gone' | 'db'; error: string };
type ErrLike = { code?: string | null } | null;

function isNoTable(error: ErrLike): boolean {
  return error?.code === '42P01' || error?.code === 'PGRST205';
}

function fail(error: ErrLike, what: string): StoreFail {
  if (isNoTable(error)) {
    return { ok: false, code: 'no_table', error: '소모품 표가 아직 없어요 — SQL 68번(consumables_schema.sql)을 먼저 실행해 주세요.' };
  }
  console.error(`[consumables] ${what} 실패 code=${error?.code ?? 'unknown'}`);
  return { ok: false, code: 'db', error: `${what}에 실패했어요(오류 ${error?.code ?? '알 수 없음'}). 잠시 뒤 다시 해 주세요.` };
}

const len = (s: string) => [...s].length;

// ───────── 화면 값 ↔ DB 값 ─────────

type DbValues = {
  gubun: string;
  spec: string;
  vendor: string;
  item: string;
  model: string;
  maker: string;
  note: string;
  buy_price: number | null;
  sell_price: number | null;
  net_price: number | null;
  net_price_source: string;
};

/** 화면 값 → DB 값. 길이·금액을 다시 검사하고, 마진율을 직접 고쳤으면(margin 비어 있지 않음) 받은 값으로 판매단가를 다시 계산 */
export function toDbValues(entry: ConsumableInput): { ok: true; values: DbValues } | { ok: false; error: string } {
  const L = CONSUMABLE_LIMITS;
  const t = (s: string) => s.trim();
  const text: [string, string, number][] = [
    ['구분', t(entry.gubun), L.gubun],
    ['사양', t(entry.spec), L.spec],
    ['매입처', t(entry.vendor), L.vendor],
    ['품목', t(entry.item), L.item],
    ['모델명', t(entry.model), L.model],
    ['제조사', t(entry.manufacturer), L.maker],
    ['비고', t(entry.note), L.note],
  ];
  for (const [label, v, max] of text) {
    if (len(v) > max) return { ok: false, error: `${label}은(는) ${max}자까지만 적을 수 있어요.` };
  }
  if (!t(entry.item)) return { ok: false, error: '품목은 필수예요.' };

  const buy = parseWon(entry.purchasePrice);
  if (!buy.ok) return { ok: false, error: '구매단가는 0~10억 사이 숫자(원)로 적어 주세요. 예: 18,480' };
  const sell = parseWon(entry.salePrice);
  if (!sell.ok) return { ok: false, error: '판매단가는 0~10억 사이 숫자(원)로 적어 주세요. 예: 25,000' };

  let sellValue = sell.value;
  const marginRaw = t(entry.margin);
  if (marginRaw) {
    const m = parseMargin(marginRaw);
    if (m === null) return { ok: false, error: '마진율은 숫자로 적어 주세요. 예: 30 또는 30%' };
    // 구매단가가 없거나 0 이면 마진율을 못 구함 → 입력은 받되 판매단가는 안 바꿈
    if (buy.value !== null && buy.value > 0) {
      const derived = sellFromMargin(buy.value, m);
      if (derived === null) return { ok: false, error: '그 마진율로는 판매단가가 0~10억 원 안에 안 들어와요.' };
      sellValue = derived;
    }
  }

  const net = splitInternetPrice(entry.internetPrice);
  if (len(net.source) > L.netSource) return { ok: false, error: `인터넷가격은 ${L.netSource}자까지만 적을 수 있어요.` };

  return {
    ok: true,
    values: {
      gubun: text[0][1],
      spec: text[1][1],
      vendor: text[2][1],
      item: text[3][1],
      model: text[4][1],
      maker: text[5][1],
      note: text[6][1],
      buy_price: buy.value,
      sell_price: sellValue,
      net_price: net.amount,
      net_price_source: net.source,
    },
  };
}

function itemOf(r: DbRow): ConsumableItem {
  return {
    id: r.id,
    updatedAt: r.updated_at,
    gubun: r.gubun,
    spec: r.spec,
    vendor: r.vendor,
    purchasePrice: formatWon(r.buy_price),
    item: r.item,
    model: r.model,
    manufacturer: r.maker,
    salePrice: formatWon(r.sell_price),
    margin: '',
    marginShown: marginText(r.buy_price, r.sell_price),
    internetPrice: joinInternetPrice(r.net_price, r.net_price_source),
    note: r.note,
  };
}

// ───────── 읽기 ─────────

export type ConsumablesNotice = { text: string; by: string; updatedAt: string };
export type ConsumablesListResult =
  | { ok: true; items: ConsumableItem[]; notice: ConsumablesNotice }
  | StoreFail;

export async function listConsumables(): Promise<ConsumablesListResult> {
  const supabase = createAdminClient();
  const rows: DbRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from(TABLE)
      .select(COLS)
      .is('deleted_at', null)
      .order('sort_no', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + 999);
    if (error) return fail(error, '소모품 읽기');
    const page = (data ?? []) as DbRow[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const notice = await readNotice();
  if (!notice.ok) return notice;
  return { ok: true, items: rows.map(itemOf), notice: notice.notice };
}

async function readNotice(): Promise<{ ok: true; notice: ConsumablesNotice } | StoreFail> {
  const supabase = createAdminClient();
  const { data, error } = await supabase.from(SETTINGS).select('notice,notice_by,updated_at').eq('id', 'main').maybeSingle();
  if (error) return fail(error, '안내 글 읽기');
  const r = data as { notice: string; notice_by: string; updated_at: string } | null;
  return { ok: true, notice: { text: r?.notice ?? '', by: r?.notice_by ?? '', updatedAt: r?.updated_at ?? '' } };
}

/** 줄 id 들의 지금 updated_at(지운 줄은 빠짐) */
async function readStamps(ids: string[]): Promise<{ ok: true; map: Map<string, string> } | StoreFail> {
  const supabase = createAdminClient();
  const map = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from(TABLE)
      .select('id,updated_at')
      .in('id', ids.slice(i, i + 200))
      .is('deleted_at', null);
    if (error) return fail(error, '소모품 확인');
    for (const r of (data ?? []) as { id: string; updated_at: string }[]) map.set(r.id, r.updated_at);
  }
  return { ok: true, map };
}

// ───────── 쓰기 ─────────

export async function createConsumableRow(values: DbValues, by: string): Promise<{ ok: true } | StoreFail> {
  const supabase = createAdminClient();
  // 새 줄은 맨 아래 — 지운 줄 포함 가장 큰 차례 + 10
  const top = await supabase.from(TABLE).select('sort_no').order('sort_no', { ascending: false }).limit(1);
  if (top.error) return fail(top.error, '저장');
  const maxNo = (top.data?.[0] as { sort_no: number } | undefined)?.sort_no ?? 0;
  const { error } = await supabase.from(TABLE).insert({ ...values, sort_no: maxNo + SORT_STEP, updated_by: by });
  if (error) return fail(error, '저장');
  return { ok: true };
}

export type RowUpdate = { id: string; expectUpdatedAt: string; values: DbValues };

/** 여러 줄 고치기 — 먼저 줄마다 updated_at 이 같은지 확인하고 하나라도 다르면 아무것도 안 씀. 쓸 때도 줄마다 updated_at 조건부 */
export async function updateConsumableRows(updates: RowUpdate[], by: string): Promise<{ ok: true; changed: number } | StoreFail> {
  const stamps = await readStamps(updates.map((u) => u.id));
  if (!stamps.ok) return stamps;
  for (const u of updates) {
    const now = stamps.map.get(u.id);
    if (now === undefined) return { ok: false, code: 'gone', error: '그 사이 다른 사람이 지운 줄이 있어요 — 화면을 새로 읽은 뒤 다시 해 주세요.' };
    if (now !== u.expectUpdatedAt) {
      return { ok: false, code: 'conflict', error: '그 사이 다른 사람이 고친 줄이 있어요 — 아무것도 안 바꿨어요. 화면을 새로 읽은 뒤 다시 해 주세요.' };
    }
  }
  const supabase = createAdminClient();
  let changed = 0;
  for (const u of updates) {
    const { data, error } = await supabase
      .from(TABLE)
      .update({ ...u.values, updated_by: by })
      .eq('id', u.id)
      .eq('updated_at', u.expectUpdatedAt)
      .is('deleted_at', null)
      .select('id');
    if (error) {
      const f = fail(error, '저장');
      return changed > 0 ? { ...f, error: `${changed}줄만 저장되고 멈췄어요. ${f.error}` } : f;
    }
    if (!data || data.length === 0) {
      return {
        ok: false,
        code: 'conflict',
        error: changed > 0 ? `${changed}줄만 저장되고 멈췄어요 — 그 사이 다른 사람이 고친 줄이 있어요. 화면을 새로 읽어 주세요.` : '그 사이 다른 사람이 고쳤어요 — 아무것도 안 바꿨어요. 화면을 새로 읽은 뒤 다시 해 주세요.',
      };
    }
    changed += 1;
  }
  return { ok: true, changed };
}

/** 지우기 = 표시만(deleted_at·deleted_by). 줄마다 updated_at 이 같을 때만 */
export async function softDeleteConsumableRows(
  targets: { id: string; expectUpdatedAt: string }[],
  by: string,
): Promise<{ ok: true; deleted: number } | StoreFail> {
  const stamps = await readStamps(targets.map((t) => t.id));
  if (!stamps.ok) return stamps;
  for (const t of targets) {
    const now = stamps.map.get(t.id);
    if (now === undefined) return { ok: false, code: 'gone', error: '이미 지워졌거나 없는 줄이 있어요 — 화면을 새로 읽어 주세요.' };
    if (now !== t.expectUpdatedAt) {
      return { ok: false, code: 'conflict', error: '그 사이 다른 사람이 고친 줄이 있어요 — 아무것도 안 지웠어요. 화면을 새로 읽은 뒤 다시 해 주세요.' };
    }
  }
  const supabase = createAdminClient();
  const stamp = new Date().toISOString();
  let deleted = 0;
  for (const t of targets) {
    const { data, error } = await supabase
      .from(TABLE)
      .update({ deleted_at: stamp, deleted_by: by, updated_by: by })
      .eq('id', t.id)
      .eq('updated_at', t.expectUpdatedAt)
      .is('deleted_at', null)
      .select('id');
    if (error) {
      const f = fail(error, '삭제');
      return deleted > 0 ? { ...f, error: `${deleted}줄만 지우고 멈췄어요. ${f.error}` } : f;
    }
    if (data && data.length > 0) deleted += 1;
  }
  return { ok: true, deleted };
}

/** 머리 안내 글 저장 — expectUpdatedAt 은 화면이 본 값('' = 줄이 아직 없음) */
export async function saveConsumablesNotice(text: string, by: string, expectUpdatedAt: string): Promise<{ ok: true } | StoreFail> {
  const supabase = createAdminClient();
  if (!expectUpdatedAt) {
    const { error } = await supabase.from(SETTINGS).insert({ id: 'main', notice: text, notice_by: by });
    if (error) return error.code === '23505' ? { ok: false, code: 'conflict', error: '그 사이 다른 사람이 고쳤어요 — 화면을 새로 읽어 주세요.' } : fail(error, '안내 글 저장');
    return { ok: true };
  }
  const { data, error } = await supabase
    .from(SETTINGS)
    .update({ notice: text, notice_by: by })
    .eq('id', 'main')
    .eq('updated_at', expectUpdatedAt)
    .select('id');
  if (error) return fail(error, '안내 글 저장');
  if (!data || data.length === 0) return { ok: false, code: 'conflict', error: '그 사이 다른 사람이 고쳤어요 — 화면을 새로 읽은 뒤 다시 해 주세요.' };
  return { ok: true };
}
