import 'server-only';

/**
 * 🔎 청구 전체 비교 — ERP 청구 표 **전체**(복합기 등 IT 아닌 청구 포함, 약 17만 줄)를 옛 길·새 길로 같은 때 읽어 번호마다 견줌.
 * 설계 docs/tasks/2026-12-17-works-open-api.md §7 4단계(청구 대조를 새 길로 옮기기 전 확인).
 *
 * 지금 [대조]·[반영](app/rentals/actions.ts)은 청구 표 전체를 읽고 "안 온 줄 = 지워진 줄"로 보므로,
 * 새 길이 옛 길과 **번호 하나까지 같은 줄을 주는지**가 옮겨도 되는 조건(한 달·IT 만 견주던 비교 상자 청구 칸과 다름).
 *
 *  - 옛 길 = lib/works/client.ts fetchAllWorksRows(지금 대조와 같은 읽기) · 새 길 = lib/rentals/worksBilling.ts readOpenBillingRows(대조가 쓸 그 함수)
 *  - **읽기만** — 우리 DB·ERP·구글시트 어디에도 안 씀. 사람이 [청구 전체 비교]를 누를 때만(폴링 0).
 *  - 결과는 숫자와 칸 이름만 — 번호·금액·거래처 없음. 로그 `[works-compare] billing-full …` 숫자만.
 *  - 두 번 읽는 사이 바뀐 줄(청구를 만드는 중 등)은 다르게 셀 수 있음 → 0 이 아니면 잠시 뒤 다시 눌러 봄.
 *
 * 한 서버 인스턴스에서 한 번에 하나만.
 */
import { fetchAllWorksRows, isWorksConfigured } from '@/lib/works/client';
import { WORKS_SOURCE } from '@/lib/works/config';
import {
  buildColumns,
  comparedCols,
  countDiffs,
  diffRowSets,
  type BillingFullCompareOutcome,
  type BillingFullCompareResult,
  type CompareRead,
  type CompareRow,
} from '@/lib/works/compareRows';
import { isWorksOpenConfigured, readWorksOpenBillingIds, worksOpenCodeOf, type WorksOpenIds } from '@/lib/works/openClient';
import { BILLING_OPEN_FIELDS } from '@/lib/works/openMap';
import { readOpenBillingRows, WORKS_BILLING_SELECT_COLS, type WorksBillingApiRow } from './worksBilling';

/** 비교 전체 시간 — /rentals 화면 maxDuration 300초 안 */
const BUDGET_MS = 240_000;
/** 견줄 때 묶음 이름(청구 권한이 전체일 때만 견주므로) */
const FULL_SCOPES = ['billing'];

let running = false;

type Read<T> = { ok: true; value: T; ms: number } | { ok: false; code: string; ms: number };

async function readOld(deadlineAt: number): Promise<Read<WorksBillingApiRow[]>> {
  const t0 = Date.now();
  if (!isWorksConfigured()) return { ok: false, code: 'old_config', ms: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const rows = await Promise.race([
      fetchAllWorksRows<WorksBillingApiRow>('billings', WORKS_BILLING_SELECT_COLS),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('old_timeout')), Math.max(0, deadlineAt - Date.now()));
      }),
    ]);
    if (!Array.isArray(rows) || !rows.every((r) => r && Number.isSafeInteger((r as { id?: unknown }).id))) {
      return { ok: false, code: 'old_shape', ms: Date.now() - t0 };
    }
    return { ok: true, value: rows, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, code: e instanceof Error && e.message === 'old_timeout' ? 'old_timeout' : 'old_read', ms: Date.now() - t0 };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

type NewValue = { kind: 'rows'; rows: WorksBillingApiRow[]; pages: number } | { kind: 'it_only' };

async function readNew(deadlineAt: number): Promise<Read<NewValue>> {
  const t0 = Date.now();
  try {
    const r = await readOpenBillingRows(deadlineAt);
    return { ok: true, value: r.ok ? { kind: 'rows', rows: r.rows, pages: r.pages } : { kind: 'it_only' }, ms: Date.now() - t0 };
  } catch (e) {
    const code = e instanceof Error && e.message === 'bad_shape' ? 'works_shape' : worksOpenCodeOf(e);
    return { ok: false, code, ms: Date.now() - t0 };
  }
}

async function readIds(deadlineAt: number): Promise<Read<WorksOpenIds>> {
  const t0 = Date.now();
  try {
    return { ok: true, value: await readWorksOpenBillingIds({ deadlineAt }), ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, code: worksOpenCodeOf(e), ms: Date.now() - t0 };
  }
}

function byId(rows: readonly WorksBillingApiRow[]): Map<number, CompareRow> {
  const m = new Map<number, CompareRow>();
  for (const r of rows) m.set(r.id, r);
  return m;
}

/** 비교 한 번(서버 액션 app/rentals/worksCompareActions.ts runWorksBillingCompare 만 부름) */
export async function compareBillingFull(): Promise<BillingFullCompareOutcome> {
  if (!isWorksOpenConfigured()) {
    return {
      ok: false,
      code: 'works_no_key',
      message: '새 창구 열쇠가 없어요 — 열쇠(WORKS_OPEN_API_TOKEN)가 들어간 배포 화면에서만 비교할 수 있어요.',
    };
  }
  if (running) return { ok: false, code: 'busy', message: '다른 청구 비교가 돌고 있어요 — 끝난 뒤 다시 눌러 주세요.' };
  running = true;
  try {
    return { ok: true, result: await run() };
  } finally {
    running = false;
  }
}

async function run(): Promise<BillingFullCompareResult> {
  const t0 = Date.now();
  const deadlineAt = t0 + BUDGET_MS;
  const [oldR, newR, idsR] = await Promise.all([readOld(deadlineAt), readNew(deadlineAt), readIds(deadlineAt)]);

  const cols = comparedCols(BILLING_OPEN_FIELDS, FULL_SCOPES);
  const oldRows = oldR.ok ? oldR.value : null;
  const newRows = newR.ok && newR.value.kind === 'rows' ? newR.value.rows : null;

  let counts: ReturnType<typeof countDiffs> | null = null;
  let same = 0;
  if (oldRows && newRows) {
    const oldMap = byId(oldRows);
    const newMap = byId(newRows);
    counts = countDiffs(diffRowSets(oldMap, newMap, cols), cols);
    let both = 0;
    for (const id of oldMap.keys()) if (newMap.has(id)) both++;
    same = both - counts.valueRows - counts.formRows;
  }

  const fullScope = newR.ok ? newR.value.kind === 'rows' : newR.code === 'works_scope' ? false : null;
  const oldRead: CompareRead = oldR.ok ? { ok: true, rows: oldR.value.length, ms: oldR.ms } : { ok: false, code: oldR.code, ms: oldR.ms };
  const newRead: CompareRead = newR.ok
    ? newR.value.kind === 'rows'
      ? { ok: true, rows: newR.value.rows.length, ms: newR.ms, pages: newR.value.pages }
      : { ok: false, code: 'it_only', ms: newR.ms }
    : { ok: false, code: newR.code, ms: newR.ms };
  const idsRead: BillingFullCompareResult['ids'] = idsR.ok
    ? { ok: true, rows: idsR.value.count, ms: idsR.ms, sameAsNew: newRows ? idsR.value.count === newRows.length : null }
    : { ok: false, code: idsR.code, ms: idsR.ms, sameAsNew: null };

  const result: BillingFullCompareResult = {
    at: new Date().toISOString(),
    ms: Date.now() - t0,
    live: WORKS_SOURCE.billing,
    fullScope,
    old: oldRead,
    new: newRead,
    ids: idsRead,
    compared: counts !== null,
    same,
    onlyOld: counts?.onlyOld ?? 0,
    onlyNew: counts?.onlyNew ?? 0,
    valueRows: counts?.valueRows ?? 0,
    formRows: counts?.formRows ?? 0,
    columns: buildColumns(BILLING_OPEN_FIELDS, [], FULL_SCOPES, counts, null),
  };

  const rd = (r: CompareRead) => (r.ok ? String(r.rows) : r.code);
  console.info(
    `[works-compare] billing-full live=${result.live} old=${rd(oldRead)} new=${rd(newRead)} ids=${rd(idsRead)}` +
      ` same=${same} onlyOld=${result.onlyOld} onlyNew=${result.onlyNew} valueRows=${result.valueRows} formRows=${result.formRows}` +
      ` oldMs=${oldRead.ms} newMs=${newRead.ms} ms=${result.ms}`,
  );
  return result;
}
