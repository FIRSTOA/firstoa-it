import 'server-only';

/**
 * 🔎 옛 길·새 길 비교 — firstoa-works 임대리스트·청구를 두 길로 **같은 때** 읽어 줄 수와 다른 칸만 셈.
 * 설계 docs/tasks/2026-12-17-works-open-api.md §6("옮기는 동안만 보이는 상자") · §7("비교하는 법") · §11 1차.
 *
 *  - 옛 길 = lib/works/client.ts 의 **기존 함수를 부르기만**(fetchAllWorksRows · fetchWorksAssetsWhere — 그 파일은 안 고침)
 *  - 새 길 = lib/works/openClient.ts(읽기 전용 창구)
 *  - **읽기만** — 우리 DB·구글시트·네이버·카톡·ERP 어디에도 안 씀. 사람이 [비교하기]를 누를 때만(폴링·화면 열 때 자동 0).
 *  - 결과는 숫자와 칸 이름만(compareRows.ts WorksCompareResult) — 값·거래처명·자산번호·줄 번호는 화면에도 로그에도 없음.
 *  - 다른 줄은 **그 줄만** 두 길로 한 번 더 읽고 그래도 다르면 셈(두 번 읽는 사이 바뀐 줄 거르기). 다른 줄이 많으면 앞 60줄만.
 *  - 청구는 **이번 달(한국) 한 달만** 견줌. 단 옛 길(client.ts)엔 달로 거르는 함수가 없어 청구 표 전체를 한 번 읽고 그 달만 골라냄
 *    (지금 [대조]와 같은 읽기 — 새 길은 그 달만 받음). 청구는 옛 길로 번호 몇 개만 다시 읽는 함수가 없어 다시 읽기 없음.
 *
 * 한 서버 인스턴스에서 한 번에 하나만(둘이 동시에 누르면 뒤는 '다른 비교가 돌고 있어요').
 */
import { fetchAllWorksRows, fetchWorksAssetsWhere, isWorksConfigured } from './client';
import {
  buildColumns,
  comparedCols,
  countDiffs,
  countEntryFallback,
  diffRowSets,
  mergeRecheck,
  pickRecheckIds,
  type CompareRead,
  type CompareRow,
  type DiffCounts,
  type RowDiff,
  type WorksCompareOutcome,
  type WorksCompareResult,
} from './compareRows';
import { countOddItItems, isWorksItItem } from './itItems';
import {
  WorksOpenError,
  isWorksOpenConfigured,
  readWorksOpenBillingIds,
  readWorksOpenBillings,
  readWorksOpenLease,
  readWorksOpenLeaseById,
  readWorksOpenLeaseIds,
  readWorksOpenMe,
  worksOpenCodeOf,
  type WorksOpenBillingRead,
  type WorksOpenIds,
  type WorksOpenLeaseRead,
} from './openClient';
import { BILLING_OPEN_FIELDS, LEASE_NOT_IN_OPEN, LEASE_OPEN_FIELDS, scopeOn } from './openMap';

/** 다른 줄 다시 읽기 최대(새 길은 번호 하나에 한 번씩 부름 — ERP 에 부담 안 가게) */
const RECHECK_MAX = 60;
/** 비교 전체 시간 — /rentals 화면 maxDuration 300초 안 */
const COMPARE_BUDGET_MS = 240_000;
/** 다시 읽기를 시작하려면 남아 있어야 하는 시간 */
const RECHECK_MIN_LEFT_MS = 30_000;
/** 옛 길로 다시 읽을 때 시간 제한 */
const OLD_RECHECK_TIMEOUT_MS = 15_000;

let running = false;

/** 한국 기준 이번 달 YYYY-MM(lib/homeDashboard.ts kstToday 와 같은 방식 — 아침 9시 전 어긋남 없음) */
function kstMonth(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
}

type OldRead = { ok: true; rows: CompareRow[]; ms: number } | { ok: false; code: string; ms: number };

/** 옛 길 읽기 — client.ts 함수는 시간 제한이 없어 남은 시간까지만 기다림(넘으면 old_timeout, 읽기는 뒤에서 끝남) */
async function readOld(table: 'assets' | 'billings', cols: string, deadlineAt: number): Promise<OldRead> {
  const t0 = Date.now();
  if (!isWorksConfigured()) return { ok: false, code: 'old_config', ms: 0 };
  const left = deadlineAt - Date.now();
  if (left <= 0) return { ok: false, code: 'old_timeout', ms: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const rows = await Promise.race([
      fetchAllWorksRows<Record<string, unknown>>(table, cols),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('old_timeout')), left);
      }),
    ]);
    if (!Array.isArray(rows) || !rows.every((r) => r && typeof r === 'object' && Number.isSafeInteger((r as { id?: unknown }).id))) {
      return { ok: false, code: 'old_shape', ms: Date.now() - t0 };
    }
    return { ok: true, rows, ms: Date.now() - t0 };
  } catch (e) {
    // 오류 글엔 HTTP 상태만 있지만 그래도 화면·로그엔 code 만
    return { ok: false, code: e instanceof Error && e.message === 'old_timeout' ? 'old_timeout' : 'old_read', ms: Date.now() - t0 };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

type NewRead<T> = { ok: true; value: T; ms: number } | { ok: false; code: string; ms: number; missing?: string[] };

async function tryNew<T>(fn: () => Promise<T>): Promise<NewRead<T>> {
  const t0 = Date.now();
  try {
    return { ok: true, value: await fn(), ms: Date.now() - t0 };
  } catch (e) {
    const code = worksOpenCodeOf(e);
    const missing = e instanceof WorksOpenError && e.code === 'works_column' ? [...e.columns] : undefined;
    return { ok: false, code, ms: Date.now() - t0, ...(missing ? { missing } : {}) };
  }
}

const failRead = (r: { code: string; ms: number; missing?: string[] }): CompareRead => ({
  ok: false,
  code: r.code,
  ms: r.ms,
  ...(r.missing ? { missing: r.missing } : {}),
});

function byId(rows: Iterable<CompareRow>): Map<number, CompareRow> {
  const m = new Map<number, CompareRow>();
  for (const r of rows) m.set(r.id as number, r);
  return m;
}

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

/** 비교 한 번(서버 액션 app/rentals/worksCompareActions.ts 만 부름) */
export async function compareWorksSources(): Promise<WorksCompareOutcome> {
  if (!isWorksOpenConfigured()) {
    return {
      ok: false,
      code: 'works_no_key',
      message: '새 창구 열쇠가 없어요 — 열쇠(WORKS_OPEN_API_TOKEN)가 들어간 배포 화면에서만 비교할 수 있어요.',
    };
  }
  if (running) return { ok: false, code: 'busy', message: '다른 비교가 돌고 있어요 — 끝난 뒤 다시 눌러 주세요.' };
  running = true;
  try {
    return { ok: true, result: await run() };
  } finally {
    running = false;
  }
}

async function run(): Promise<WorksCompareResult> {
  const t0 = Date.now();
  const deadlineAt = t0 + COMPARE_BUDGET_MS;
  const month = kstMonth();
  const leaseDbCols = LEASE_OPEN_FIELDS.map((x) => x.db);
  const oldLeaseCols = [...leaseDbCols, ...LEASE_NOT_IN_OPEN.map((x) => x.db)].join(',');
  const billingCols = BILLING_OPEN_FIELDS.map((x) => x.db).join(',');

  // ── 두 길을 같은 때 ──
  const oldSide = (async () => {
    const lease = await readOld('assets', oldLeaseCols, deadlineAt);
    const billing = await readOld('billings', billingCols, deadlineAt);
    return { lease, billing };
  })();

  const newSide = (async () => {
    const me = await tryNew(() => readWorksOpenMe({ deadlineAt }));
    const scopes = me.ok ? me.value.scopes : [];
    const skipped = (): NewRead<never> => ({ ok: false, code: me.ok ? 'works_scope' : 'skipped', ms: 0 });
    const canBilling = me.ok && scopeOn('billing.it', scopes);
    const [lease, leaseIds, billingIds, billing] = await Promise.all([
      me.ok ? tryNew<WorksOpenLeaseRead>(() => readWorksOpenLease({ cols: leaseDbCols, scopes, deadlineAt })) : Promise.resolve(skipped()),
      me.ok ? tryNew<WorksOpenIds>(() => readWorksOpenLeaseIds({ deadlineAt })) : Promise.resolve(skipped()),
      canBilling ? tryNew<WorksOpenIds>(() => readWorksOpenBillingIds({ deadlineAt })) : Promise.resolve(skipped()),
      canBilling
        ? tryNew<WorksOpenBillingRead>(() => readWorksOpenBillings({ scopes, month, deadlineAt }))
        : Promise.resolve(skipped()),
    ]);
    return { me, scopes, lease, leaseIds, billingIds, billing };
  })();

  const [oldR, newR] = await Promise.all([oldSide, newSide]);
  const scopes = newR.scopes;

  // ── 임대리스트 ──
  const leaseCols = comparedCols(LEASE_OPEN_FIELDS, scopes);
  let leaseCounts: DiffCounts | null = null;
  let settled = 0;
  let rechecked = 0;
  let notRechecked = 0;
  let recheckError: string | null = null;
  const oldLeaseRows = oldR.lease.ok ? oldR.lease.rows : null;
  const newLeaseRows = newR.lease.ok ? newR.lease.value.rows : null;

  if (oldLeaseRows && newLeaseRows) {
    const first = diffRowSets(byId(oldLeaseRows), byId(newLeaseRows), leaseCols);
    const ids = pickRecheckIds(first, RECHECK_MAX);
    let recheckedSet = new Set<number>();
    let second = new Map<number, RowDiff>();
    if (ids.length && deadlineAt - Date.now() > RECHECK_MIN_LEFT_MS) {
      try {
        if (!isWorksConfigured()) throw new Error('old_config');
        const [reOld, reNew] = await Promise.all([
          fetchWorksAssetsWhere<Record<string, unknown>>({ ids }, oldLeaseCols, { limit: ids.length, timeoutMs: OLD_RECHECK_TIMEOUT_MS }),
          Promise.all(ids.map((id) => readWorksOpenLeaseById(id, { cols: leaseDbCols, scopes, deadlineAt }))),
        ]);
        if (!Array.isArray(reOld) || !reOld.every((r) => r && Number.isSafeInteger((r as { id?: unknown }).id))) throw new Error('old_shape');
        const want = new Set(ids);
        const reOldMap = byId(reOld.filter((r) => want.has(r.id as number)));
        const reNewMap = byId(reNew.filter((r): r is NonNullable<typeof r> => r !== null && want.has(r.id as number)));
        second = diffRowSets(reOldMap, reNewMap, leaseCols);
        recheckedSet = want;
      } catch (e) {
        recheckError = e instanceof WorksOpenError ? e.code : e instanceof Error && e.message.startsWith('old_') ? e.message : 'old_read';
      }
    }
    const merged = mergeRecheck(first, recheckedSet, second);
    settled = merged.settled;
    rechecked = recheckedSet.size;
    notRechecked = first.size - recheckedSet.size;
    leaseCounts = countDiffs(merged.final, leaseCols);
  }

  const itSource = newLeaseRows ? ('new' as const) : oldLeaseRows ? ('old' as const) : null;
  const itRowsSrc = newLeaseRows ?? oldLeaseRows;
  const odd = itRowsSrc
    ? countOddItItems(itRowsSrc.map((r) => ({ item: r.item_category, status: r.rental_status })))
    : { items: [], more: 0 };

  const leaseIdsRead: WorksCompareResult['lease']['ids'] = newR.leaseIds.ok
    ? {
        ok: true,
        rows: newR.leaseIds.value.count,
        ms: newR.leaseIds.ms,
        sameAsNew: newLeaseRows ? newR.leaseIds.value.count === newLeaseRows.length : null,
      }
    : failRead(newR.leaseIds);

  // ── 청구(이번 달 · IT 품목) ──
  const itemById = new Map<number, unknown>();
  for (const r of itRowsSrc ?? []) itemById.set(r.id as number, r.item_category);
  const itFilter: 'new' | 'old' | 'none' = itSource ?? 'none';
  const isItBilling = (r: CompareRow) => {
    const a = r.asset_id;
    return typeof a === 'number' && isWorksItItem(itemById.get(a));
  };
  const billingCompareCols = comparedCols(BILLING_OPEN_FIELDS, scopes);

  let oldItTotal: number | null = null;
  let oldMonth: CompareRow[] | null = null;
  if (oldR.billing.ok && itFilter !== 'none') {
    let total = 0;
    oldMonth = [];
    for (const r of oldR.billing.rows) {
      if (!isItBilling(r)) continue;
      total++;
      if (s(r.billing_month) === month) oldMonth.push(r);
    }
    oldItTotal = total;
  }
  let newMonth: CompareRow[] | null = null;
  if (newR.billing.ok && itFilter !== 'none') {
    newMonth = newR.billing.value.rows.filter((r) => s(r.billing_month) === month && isItBilling(r));
  }
  let billingCounts: DiffCounts | null = null;
  if (oldMonth && newMonth) {
    billingCounts = countDiffs(diffRowSets(byId(oldMonth), byId(newMonth), billingCompareCols), billingCompareCols);
  }

  const result: WorksCompareResult = {
    at: new Date().toISOString(),
    month,
    scopes: [...scopes].sort(),
    meError: newR.me.ok ? null : failRead(newR.me),
    lease: {
      old: oldR.lease.ok ? { ok: true, rows: oldR.lease.rows.length, ms: oldR.lease.ms } : { ok: false, code: oldR.lease.code, ms: oldR.lease.ms },
      new: newR.lease.ok
        ? { ok: true, rows: newR.lease.value.rows.length, ms: newR.lease.ms, pages: newR.lease.value.pages }
        : failRead(newR.lease),
      ids: leaseIdsRead,
      compared: leaseCounts !== null,
      onlyOld: leaseCounts?.onlyOld ?? 0,
      onlyNew: leaseCounts?.onlyNew ?? 0,
      valueRows: leaseCounts?.valueRows ?? 0,
      formRows: leaseCounts?.formRows ?? 0,
      settled,
      rechecked,
      notRechecked,
      recheckError,
      columns: buildColumns(LEASE_OPEN_FIELDS, LEASE_NOT_IN_OPEN, scopes, leaseCounts, oldLeaseRows),
      itRows: itRowsSrc ? itRowsSrc.filter((r) => isWorksItItem(r.item_category)).length : null,
      itFrom: itSource,
      entryFallback: oldLeaseRows ? countEntryFallback(oldLeaseRows) : null,
    },
    billing: {
      ids: newR.billingIds.ok ? { ok: true, rows: newR.billingIds.value.count, ms: newR.billingIds.ms } : failRead(newR.billingIds),
      oldItTotal,
      old: oldR.billing.ok
        ? oldMonth
          ? { ok: true, rows: oldMonth.length, ms: oldR.billing.ms }
          : { ok: false, code: 'no_it_filter', ms: oldR.billing.ms }
        : { ok: false, code: oldR.billing.code, ms: oldR.billing.ms },
      new: newR.billing.ok
        ? newMonth
          ? { ok: true, rows: newMonth.length, ms: newR.billing.ms, pages: newR.billing.value.pages }
          : { ok: false, code: 'no_it_filter', ms: newR.billing.ms }
        : failRead(newR.billing),
      compared: billingCounts !== null,
      itFilter,
      onlyOld: billingCounts?.onlyOld ?? 0,
      onlyNew: billingCounts?.onlyNew ?? 0,
      valueRows: billingCounts?.valueRows ?? 0,
      formRows: billingCounts?.formRows ?? 0,
      columns: buildColumns(BILLING_OPEN_FIELDS, [], scopes, billingCounts, null),
    },
    oddItems: odd.items,
    oddItemsMore: odd.more,
    oddFrom: itSource,
    ms: Date.now() - t0,
  };

  const L = result.lease;
  const B = result.billing;
  console.info(
    `[works-compare] me=${newR.me.ok ? 'ok' : newR.me.code} scopes=${result.scopes.length}` +
      ` leaseOld=${L.old.ok ? L.old.rows : L.old.code} leaseNew=${L.new.ok ? L.new.rows : L.new.code} leaseIds=${L.ids.ok ? L.ids.rows : L.ids.code}` +
      ` onlyOld=${L.onlyOld} onlyNew=${L.onlyNew} valueRows=${L.valueRows} formRows=${L.formRows} settled=${L.settled} recheck=${L.rechecked}/${L.rechecked + L.notRechecked}${L.recheckError ? `(${L.recheckError})` : ''}` +
      ` billIds=${B.ids.ok ? B.ids.rows : B.ids.code} billOld=${B.old.ok ? B.old.rows : B.old.code} billNew=${B.new.ok ? B.new.rows : B.new.code}` +
      ` billValueRows=${B.valueRows} odd=${result.oddItems.length + result.oddItemsMore} ms=${result.ms}`,
  );
  return result;
}
