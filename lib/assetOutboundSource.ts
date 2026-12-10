import 'server-only';

import { buildOutboundEvents, buildOutboundSummary, needsPcGubun, PREP_STOCK_MEMO_HEAD, type LiveWhatMap, type OutboundEvent, type OutboundMovement, type OutboundSummary } from '@/lib/assetOutbound';
import { whatOf } from '@/lib/inventory/assetWhat';
import { isMissingWhatColumns } from '@/lib/inventory/movements';
import { isInventorySheetConfigured, listAllAssets } from '@/lib/inventory/sheets';
import type { InventoryRead } from '@/lib/inventory/tabRead';
import { ASSET_MOVEMENTS_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { TabReadFailure } from '@/lib/stocktake';

/**
 * 나간 기기 집계의 읽기 부분 — app/asset-history/outboundActions.ts 에서 그대로 옮김(2026-12-03, 입고 📊 통계가 같이 쓰려고).
 * 읽기만(쓰기 0). 두 곳(자산 이력 '나간 기기 집계'·입고 대장 📊)이 같은 기간이면 숫자가 글자까지 같아야 함 — 고칠 땐 이 한 곳만.
 */

const DAY_MS = 24 * 3600_000;
const MAX_DAYS = 92;
const COLS_NEW = 'id,asset_number,category,moved_at,from_location,to_location,memo,detail_code,spec_label,model';
const COLS_OLD = 'id,asset_number,category,moved_at,from_location,to_location,memo';

type Row = {
  id: string;
  asset_number: string;
  category: string;
  moved_at: string;
  from_location: string | null;
  to_location: string | null;
  memo: string | null;
  detail_code?: string | null;
  spec_label?: string | null;
  model?: string | null;
};

function ymdTime(ymd: unknown): number | null {
  if (typeof ymd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const t = Date.parse(`${ymd}T00:00:00+09:00`);
  if (!Number.isFinite(t)) return null;
  // 2월 30일 같은 날짜는 Date 가 다음 달로 넘겨 버리므로 되돌려 같은지 확인
  return new Date(t + 9 * 3600_000).toISOString().slice(0, 10) === ymd ? t : null;
}

type SupabaseQuery = {
  gte: (c: string, v: string) => SupabaseQuery;
  lt: (c: string, v: string) => SupabaseQuery;
  like: (c: string, v: string) => SupabaseQuery;
  or: (f: string) => SupabaseQuery;
  order: (c: string, o: { ascending: boolean }) => SupabaseQuery;
  range: (a: number, b: number) => PromiseLike<{ data: Row[] | null; error: { code?: string | null; message?: string | null } | null }>;
};

/** 1000줄 잘림 없이 끝까지(페이지) */
async function readPages(make: () => SupabaseQuery): Promise<{ rows: Row[]; error: { code?: string | null; message?: string | null } | null }> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) return { rows: out, error };
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return { rows: out, error: null };
  }
}

export type OutboundLoadResult =
  | { ok: true; summary: OutboundSummary; events: OutboundEvent[]; failed: TabReadFailure[] }
  | { ok: false; error: string };

/**
 * 나간 기기 집계 — 읽기만(쓰기 0, revalidatePath 없음). range = 한국 날짜 'YYYY-MM-DD' 양끝 포함, 최대 92일.
 * 이력 읽기: moved_at ∈ [from−7일, to+1일) 두 번(① 메모 머리글 ② 위치가 임대중으로/에서 바뀐 줄 — 같은 날 되돌림 확인용), jsonb 없음.
 * 구분·사양이 빈 줄(또는 PC 인데 기록·기록 사양으로도 구분코드가 안 나오는 줄)이 있으면 그 요청 안에서 IT재고(listAllAssets)를
 * 최대 1번 읽어 지금 값으로 채움(못 읽은 탭은 failed).
 * opts.readInventory = 시트 읽기를 부르는 쪽이 같은 요청 안에서 한 번만 읽도록 넘기는 함수(안 넘기면 listAllAssets).
 * events = summary 에 들어간 이벤트 전부(구분 채운 뒤 것).
 */
export async function loadOutboundSummary(
  range: { from: string; to: string },
  opts?: { readInventory?: () => Promise<InventoryRead> },
): Promise<OutboundLoadResult> {
  const fromT = ymdTime(range?.from);
  const toT = ymdTime(range?.to);
  if (fromT === null || toT === null) return { ok: false, error: '날짜가 올바르지 않아요.' };
  if (toT < fromT) return { ok: false, error: '끝 날짜가 시작 날짜보다 빨라요.' };
  if ((toT - fromT) / DAY_MS + 1 > MAX_DAYS) return { ok: false, error: `기간은 최대 ${MAX_DAYS}일까지만 볼 수 있어요.` };
  if (!isSupabaseConfigured()) return { ok: false, error: '데이터베이스가 설정되지 않았어요.' };

  const startIso = new Date(fromT - 7 * DAY_MS).toISOString();
  const endIso = new Date(toT + DAY_MS).toISOString();
  const supabase = createAdminClient();

  const readBoth = async (cols: string) => {
    const base = () =>
      supabase.from(ASSET_MOVEMENTS_TABLE).select(cols).gte('moved_at', startIso).lt('moved_at', endIso) as unknown as SupabaseQuery;
    const [memoRes, outRes] = await Promise.all([
      readPages(() => base().like('memo', `${PREP_STOCK_MEMO_HEAD}%`).order('moved_at', { ascending: true })),
      readPages(() => base().or('to_location.eq.임대중,from_location.eq.임대중').order('moved_at', { ascending: true })),
    ]);
    return { memoRes, outRes };
  };

  let res: Awaited<ReturnType<typeof readBoth>>;
  try {
    res = await readBoth(COLS_NEW);
    if (isMissingWhatColumns(res.memoRes.error) || isMissingWhatColumns(res.outRes.error)) res = await readBoth(COLS_OLD);
  } catch (err) {
    console.error('[outbound] 이력 읽기 오류:', (err as { code?: string } | null)?.code ?? 'unknown');
    return { ok: false, error: '자산 이력을 읽지 못했어요. 잠시 뒤 다시 눌러 주세요.' };
  }
  const failedRead = res.memoRes.error ?? res.outRes.error;
  if (failedRead) {
    console.error('[outbound] 이력 읽기 실패:', failedRead.code ?? '');
    return { ok: false, error: '자산 이력을 읽지 못했어요. 잠시 뒤 다시 눌러 주세요.' };
  }

  // 두 읽기가 겹치는 줄(임대중 + 메모)은 id 로 한 번만
  const seen = new Set<string>();
  const movements: OutboundMovement[] = [];
  for (const r of [...res.memoRes.rows, ...res.outRes.rows]) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    movements.push({
      id: r.id,
      assetNumber: r.asset_number,
      category: r.category,
      movedAt: r.moved_at,
      fromLocation: r.from_location,
      toLocation: r.to_location,
      memo: r.memo ?? '',
      detailCode: r.detail_code ?? '',
      specLabel: r.spec_label ?? '',
      model: r.model ?? '',
    });
  }

  let live: LiveWhatMap | undefined;
  let failed: TabReadFailure[] = [];
  // 빈 기록 + 기록은 있는데 PC 구분이 구분코드 꼴이 아닌 줄(출고 때 사양이 비어 모델명만 남은 줄 등 — 2026-12-10 신고)
  const needLive = buildOutboundEvents(movements, range).filter((e) => e.whatFrom === 'none' || needsPcGubun(e.category, e.what));
  if (needLive.length > 0 && isInventorySheetConfigured()) {
    try {
      const read = await (opts?.readInventory ?? listAllAssets)();
      failed = read.failed;
      const wanted = new Map<string, Set<string>>();
      for (const e of needLive) {
        const set = wanted.get(e.assetNumber) ?? new Set<string>();
        set.add(e.category);
        wanted.set(e.assetNumber, set);
      }
      live = {};
      for (const a of read.assets) {
        const cats = wanted.get(a.assetId);
        if (!cats) continue;
        // 같은 번호가 여러 탭이면 이력의 품목과 같은 탭 것을 우선
        if (live[a.assetId] && !cats.has(a.category)) continue;
        live[a.assetId] = { ...whatOf(a), category: a.category };
      }
    } catch (err) {
      console.error('[outbound] IT재고 읽기 실패:', err instanceof Error ? err.message.slice(0, 120) : 'unknown');
      failed = [{ tab: 'IT재고', status: null, message: 'IT재고 시트를 읽지 못해 구분·사양을 못 채웠어요' }];
    }
  }

  const summary = buildOutboundSummary(movements, range, live);
  const events = summary.groups.flatMap((g) => g.rows.flatMap((r) => r.events));
  return { ok: true, summary, events, failed };
}
