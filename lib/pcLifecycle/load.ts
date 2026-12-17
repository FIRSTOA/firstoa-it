import 'server-only';

/**
 * PC 세대·교체 검토(/pc-lifecycle) — 서버 읽기 한 곳. **읽기만**(시트·works·Supabase 어디에도 쓰기 0, 서버 캐시 없음, revalidatePath 없음).
 * 설계 docs/tasks/2026-12-15-pc-generation-lifecycle.md §5 · 팀장 결정(works 납품/교체일 칸 이름 모름 → config null).
 *
 * 화면을 열 때·[다시 읽기](router.refresh) 때 한 번:
 *   ① IT재고 — **읽기 입구 lib/inventory/readSource.ts `readInventoryAssets('pc-lifecycle')`** 1회(노트북·데스크탑만, 칸 묶음 'list').
 *      스위치에 따라 구글시트 batchGet 1회 또는 **앱 DB**(담아 둔 사본 — 화면 위 "📦 n분 전 재고 기준" 띠로 알림, 2026-12-17 ②단계 M1).
 *      못 읽은 탭은 failed 그대로(메시지는 'quota'/'read_failed' 로만 줄여 브라우저로) — 앱 DB 갈래는 탭이 없어 늘 빈 목록이고 띠가 빨개집니다.
 *   ② 임대리스트 works assets(lib/works/client.ts fetchWorksAssetsForGap — 품목 조각 PC 만, 칸 = 자산번호·임대여부·거래처·품목·모델 + 납품/교체일 칸(정해졌을 때만)).
 *      칸이 null 이면 임대종료 아닌 줄만(상태 대조·거래처만 필요), 칸이 있으면 전부(처음 나간 날). 정한 칸이 works 에 없으면(400 칸 없음) 그 칸 빼고 한 번 다시.
 *      works 실패 → it_rental_list 사본(임대종료 아닌 줄 — 사본엔 납품일 칸 없음, 주황 띠) → 둘 다 실패면 상태 대조만 빠짐(화면은 뜸).
 *   ③ 입고 대장 it_receiving_log 구매입고예정·입고완료·노트북/데스크탑 — 칸 asset_id·completed_at 만, 1000줄씩 끝까지.
 * 로그 '[pc-lifecycle]' 에 code·건수·ms 만(자산번호·거래처·칸 값 없음).
 *
 * `🔍 임대리스트 칸 점검`(diagWorksColumns) — works 노트북·데스크탑 줄 몇 개를 select=* 로 읽어 **칸 이름·날짜꼴 줄 수만** 돌려줌(값 안 돌려줌·안 남김).
 */
import { stockFreshnessView, type StockFreshness } from '@/lib/inventory/freshness';
import { readInventoryAssets, stockFreshnessOf } from '@/lib/inventory/readSource';
import { failAllTabs, isQuotaFailure } from '@/lib/inventory/tabRead';
import { kstDateOf, kstTodayOf } from '@/lib/overhaulSpec/judge';
import { rentalItemToCategory } from '@/lib/rentals/spec';
import { RECEIVING_TABLE, RENTAL_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { TabReadFailure } from '@/lib/stocktake';
import type { Asset } from '@/lib/types';
import { WorksGapReadError, fetchWorksAssetSample, fetchWorksAssetsForGap, isWorksConfigured } from '@/lib/works/client';
import { FORBIDDEN_START_COLUMNS, worksDeliveryColumn } from './config';
import { PC_CATEGORIES, buildPcRows, countChecks, isPcCategory, singleAssetKey, ymdFromText, type PurchaseInfo, type RentalLine } from './rules';
import type { DeliveryState, PcLifecycleData, RentalSource, WorksDiagColumn, WorksDiagReport } from './types';

/** works 품목(item_category) 글자 조각 — 노트북·데스크탑(외부AS 업체 없는 지역 점검으로 확인한 조각에서 모니터만 뺌). 고정 값 */
const PC_ITEM_PATTERNS: readonly string[] = ['노트북', '맥북', '데스크', '본체', '조립PC', '미니PC'];

const WORKS_BASE_COLS = ['asset_code', 'rental_status', 'name', 'item_category', 'model_name'] as const;
const WORKS_PAGE_TIMEOUT_MS = 8_000;
const WORKS_TOTAL_TIMEOUT_MS = 15_000;

type WorksRow = Record<string, unknown>;

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

function isPcItem(item: string, model: string): boolean {
  const c = rentalItemToCategory(item, model);
  return c === '노트북' || c === '데스크탑';
}

function lineOf(r: WorksRow, deliveryCol: string | null): RentalLine | null {
  if (!isPcItem(str(r.item_category ?? r.item), str(r.model_name))) return null;
  const key = singleAssetKey(str(r.asset_code));
  if (!key) return null; // 빈 번호·번호 여러 개 → 잇지 않음(나누지 않음)
  return {
    key,
    renting: /임대\s*중/.test(str(r.rental_status ?? r.status)),
    name: str(r.name ?? r.vendor_name).slice(0, 80),
    delivery: deliveryCol ? ymdFromText(r[deliveryCol]) : '',
  };
}

const RENTAL_FAIL_TEXT: Record<string, string> = {
  works_config: '임대리스트(works) 접속 설정이 없어요',
  works_column: '임대리스트 칸 이름이 달라요',
  works_query: '임대리스트를 읽는 조건이 맞지 않아요',
  works_timeout: '임대리스트를 읽는 데 너무 오래 걸렸어요',
  works_http: '임대리스트(works)를 못 읽었어요',
  works_shape: '임대리스트 응답 모양이 이상해요',
  works_too_many: '임대리스트 줄이 너무 많아 끝까지 못 읽었어요',
  internal: '임대리스트를 정리하다 오류가 났어요',
};

function worksCode(e: unknown): string {
  return e instanceof WorksGapReadError ? e.code : 'internal';
}

type RentalRead = { source: RentalSource; full: boolean; lines: RentalLine[]; code: string; delivery: DeliveryState; note: string; deliveryNote: string };

async function readWorksLines(deliveryCol: string | null, totalTimeoutMs: number): Promise<RentalLine[]> {
  const cols = [...WORKS_BASE_COLS, ...(deliveryCol ? [deliveryCol] : [])].join(',');
  const rows = await fetchWorksAssetsForGap<WorksRow>(cols, {
    itemIlike: PC_ITEM_PATTERNS,
    activeOnly: deliveryCol === null, // 납품일을 볼 때만 임대종료 줄까지(처음 나간 날)
    pageTimeoutMs: WORKS_PAGE_TIMEOUT_MS,
    totalTimeoutMs,
  });
  const out: RentalLine[] = [];
  for (const r of rows) {
    const l = lineOf(r, deliveryCol);
    if (l) out.push(l);
  }
  return out;
}

/** 임대리스트 사본(it_rental_list) — 임대종료 아닌 PC 줄만(사본엔 납품일 칸 없음) */
async function readRentalCopyLines(): Promise<RentalLine[]> {
  if (!isSupabaseConfigured()) throw new Error('supabase_config');
  const supabase = createAdminClient();
  const or = PC_ITEM_PATTERNS.map((p) => `item.ilike.%${p}%`).join(',');
  const out: RentalLine[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from(RENTAL_TABLE)
      .select('asset_code, status, vendor_name, item, model_name')
      .neq('status', '임대종료')
      .or(or)
      .order('sheet_row', { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(`copy_${error.code ?? 'error'}`);
    const rows = (data ?? []) as WorksRow[];
    for (const r of rows) {
      const l = lineOf(r, null);
      if (l) out.push(l);
    }
    if (rows.length < 1000) return out;
  }
}

async function readRental(): Promise<RentalRead> {
  const col = worksDeliveryColumn();
  const deadline = Date.now() + WORKS_TOTAL_TIMEOUT_MS;
  let code = 'works_config';
  if (isWorksConfigured()) {
    try {
      const lines = await readWorksLines(col, WORKS_TOTAL_TIMEOUT_MS);
      return { source: 'works', full: col !== null, lines, code: '', delivery: col ? 'ok' : 'off', note: '', deliveryNote: '' };
    } catch (e) {
      code = worksCode(e);
    }
    // 정한 칸이 works 에 없음 → 그 칸 빼고 한 번 다시(남은 시간 안에서)
    if (col && code === 'works_column' && deadline - Date.now() > 2_000) {
      try {
        const lines = await readWorksLines(null, deadline - Date.now());
        return {
          source: 'works',
          full: false,
          lines,
          code: 'delivery_column_missing',
          delivery: 'missing',
          note: '',
          deliveryNote: `정해 둔 납품/교체일 칸(${col})이 임대리스트(works)에 없어요 — 처음 나간 날 없이 셌어요. 화면 맨 아래 칸 점검으로 이름을 다시 확인해 주세요.`,
        };
      } catch (e) {
        code = worksCode(e);
      }
    }
  }
  try {
    const lines = await readRentalCopyLines();
    return {
      source: 'copy',
      full: false,
      lines,
      code,
      delivery: col ? 'unavailable' : 'off',
      note: `${RENTAL_FAIL_TEXT[code] ?? RENTAL_FAIL_TEXT.internal} — 임대리스트 사본(임대리스트 화면에서 마지막으로 반영한 것)으로 대신 맞춰 봤어요. 사본엔 납품일 칸이 없어요.`,
      deliveryNote: '',
    };
  } catch {
    return {
      source: 'none',
      full: false,
      lines: [],
      code,
      delivery: col ? 'unavailable' : 'off',
      note: `${RENTAL_FAIL_TEXT[code] ?? RENTAL_FAIL_TEXT.internal} — 사본도 못 읽어 임대리스트와 상태 맞춰 보기·거래처가 빠졌어요. 잠시 뒤 [다시 읽기]를 눌러 주세요.`,
      deliveryNote: '',
    };
  }
}

/** 입고 대장 구매입고 입고완료(노트북·데스크탑) — 번호마다 줄 수·한국 날짜. 실패면 null */
async function readPurchases(): Promise<Map<string, PurchaseInfo> | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const supabase = createAdminClient();
    const out = new Map<string, PurchaseInfo>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from(RECEIVING_TABLE)
        .select('asset_id, completed_at')
        .eq('kind', '구매입고예정')
        .eq('status', '입고완료')
        .in('category', ['노트북', '데스크탑'])
        .order('id', { ascending: true })
        .range(from, from + 999);
      if (error) throw new Error(`receiving_${error.code ?? 'error'}`);
      const rows = (data ?? []) as { asset_id: string | null; completed_at: string | null }[];
      for (const r of rows) {
        const key = singleAssetKey(r.asset_id);
        if (!key) continue;
        const cur = out.get(key) ?? { count: 0, dates: [] };
        cur.count++;
        const d = kstDateOf(r.completed_at);
        if (d) cur.dates.push(d);
        out.set(key, cur);
      }
      if (rows.length < 1000) return out;
    }
  } catch (e) {
    console.warn(`[pc-lifecycle] purchase ${e instanceof Error ? e.message.slice(0, 40) : 'error'}`);
    return null;
  }
}

/** 못 읽은 탭 — 노트북·데스크탑 탭만, 메시지는 'quota'/'read_failed' 로만 줄여서(오류 원문을 브라우저로 안 보냄 — 띠 글은 이것으로 충분) */
function pcFailed(failed: readonly TabReadFailure[]): TabReadFailure[] {
  return failed
    .filter((f) => isPcCategory(f.tab))
    .map((f) => ({ tab: f.tab, status: f.status, message: isQuotaFailure(f) ? 'quota' : 'read_failed' }));
}

/**
 * IT재고 노트북·데스크탑 읽기 — **읽기 입구 한 곳**(lib/inventory/readSource.ts)으로 갑니다(②단계 M1).
 * 스위치(INVENTORY_READ_SOURCE·INVENTORY_DB_SCOPES)에 따라 구글시트 또는 앱 DB 를 읽고, 모양은 예전과 같습니다.
 *
 * 쓰는 칸 = 'list' 묶음 — 품목·자산번호·위치·비고(상태·회수 판정) · 사양(B)·구분·**CPU**(세대 판정 cpuGen.ts) · 브랜드·모델.
 * 품목을 노트북·데스크탑으로 좁혀 읽습니다(어차피 바로 아래에서 거릅니다 — 앱 DB 갈래는 그만큼 덜 읽음).
 *
 * 앱 DB 에서 읽었으면 '탭'이라는 게 없어 `failed` 는 늘 빈 목록입니다 — 못 읽었을 때는 시트 글로 된 띠 대신
 * "언제 것인가" 띠(stock)가 빨갛게 알립니다(읽기 입구가 시트로 되돌아가지 않음 — 설계 R4).
 */
async function readInventory(): Promise<{ assets: Asset[]; failed: TabReadFailure[]; stock: StockFreshness }> {
  try {
    const read = await readInventoryAssets('pc-lifecycle', { categories: PC_CATEGORIES, fields: 'list' });
    return {
      assets: read.assets,
      failed: read.from === 'db' ? [] : pcFailed(read.failed),
      stock: stockFreshnessOf(read),
    };
  } catch {
    return { assets: [], failed: pcFailed(failAllTabs(null, 'read_failed')), stock: { from: 'sheets', readAt: '', error: '' } };
  }
}

/** 화면 한 번 그릴 자료 — 예외를 던지지 않음(못 읽은 것은 띠로) */
export async function loadPcLifecycle(): Promise<PcLifecycleData> {
  const t0 = Date.now();
  const now = Date.now();
  const today = kstTodayOf(now);
  const readAtText = new Date(now + 9 * 3600_000).toISOString().slice(11, 16);
  const [inv, rental, purchases] = await Promise.all([readInventory(), readRental(), readPurchases()]);
  const pcAssets = inv.assets.filter((a) => isPcCategory(a.category));
  const rows = buildPcRows({
    assets: pcAssets,
    rental: { source: rental.source, full: rental.full, lines: rental.lines },
    delivery: rental.delivery,
    purchases,
    today,
  });
  const c = countChecks(rows);
  console.warn(
    `[pc-lifecycle] load pcs=${rows.length} stock=${inv.stock.from}${inv.stock.error ? ':failed' : ''} invFailed=${inv.failed.length} rental=${rental.source}${rental.code ? `:${rental.code}` : ''} lines=${rental.lines.length} delivery=${rental.delivery} purchase=${purchases ? purchases.size : 'fail'} gen=${(c.gen_blank ?? 0) + (c.gen_unknown ?? 0) + (c.gen_mismatch ?? 0) + (c.gen_oh_only ?? 0)} dateNone=${c.date_none ?? 0} status=${(c.status_mismatch ?? 0) + (c.not_in_rental ?? 0)} ms=${Date.now() - t0}`,
  );
  return {
    today,
    readAtText,
    rows,
    inventoryFailed: inv.failed,
    // "📦 n분 전 재고 기준" 띠 — 글자는 서버에서 한 번 만들어 넘김(구글시트에서 읽었으면 null = 띠 없음)
    stock: stockFreshnessView(inv.stock, now),
    rental: { source: rental.source, note: rental.note, delivery: rental.delivery, deliveryNote: rental.deliveryNote },
    purchase: {
      ok: purchases !== null,
      note: purchases ? '' : '입고 대장(구매일)을 못 읽었어요 — 구매일로 정하는 사용 기간이 빠졌어요. 잠시 뒤 [다시 읽기]를 눌러 주세요.',
    },
  };
}

// ───────── `🔍 임대리스트 칸 점검` — 칸 이름·날짜꼴 줄 수만 ─────────

const DIAG_ROWS = 30;
const COLUMN_NAME_SHOWN = /^[A-Za-z0-9_]{1,64}$/;

export async function diagWorksColumns(): Promise<WorksDiagReport> {
  const t0 = Date.now();
  const configured = worksDeliveryColumn();
  const report: WorksDiagReport = {
    readAt: new Date().toISOString(),
    ms: 0,
    sampled: 0,
    columns: [],
    configured,
    configuredFound: configured === null ? null : false,
    error: '',
  };
  const finish = (): WorksDiagReport => {
    report.ms = Date.now() - t0;
    console.warn(
      `[pc-lifecycle] diag sampled=${report.sampled} cols=${report.columns.length} dateCols=${report.columns.filter((c) => c.dateRows > 0).length} configured=${configured ? (report.configuredFound ? 'found' : 'missing') : 'none'} error=${report.error || '-'} ms=${report.ms}`,
    );
    return report;
  };
  if (!isWorksConfigured()) {
    report.error = 'works_config';
    return finish();
  }
  let rows: Record<string, unknown>[];
  try {
    rows = await fetchWorksAssetSample({ itemIlike: PC_ITEM_PATTERNS, rows: DIAG_ROWS, timeoutMs: 8_000 });
  } catch (e) {
    report.error = worksCode(e);
    return finish();
  }
  report.sampled = rows.length;
  const order: string[] = [];
  const stat = new Map<string, { dateRows: number; filledRows: number }>();
  for (const r of rows) {
    for (const [name, value] of Object.entries(r)) {
      if (!COLUMN_NAME_SHOWN.test(name)) continue; // 칸 이름 꼴이 낯설면 안 보임(값 섞임 방지)
      let s = stat.get(name);
      if (!s) {
        s = { dateRows: 0, filledRows: 0 };
        stat.set(name, s);
        order.push(name);
      }
      const filled = value !== null && value !== undefined && String(value).trim() !== '';
      if (filled) s.filledRows++;
      if (filled && typeof value !== 'object' && ymdFromText(value) !== '') s.dateRows++;
    }
  }
  // 칸 이름·숫자만 옮겨 담음(값 없음)
  report.columns = order.slice(0, 200).map(
    (name): WorksDiagColumn => ({
      name,
      dateRows: stat.get(name)?.dateRows ?? 0,
      filledRows: stat.get(name)?.filledRows ?? 0,
      forbidden: FORBIDDEN_START_COLUMNS.includes(name),
    }),
  );
  if (configured !== null) report.configuredFound = order.includes(configured);
  return finish();
}
