import 'server-only';
import { fetchAllWorksRows } from '@/lib/works/client';
import { WORKS_OPEN_PAGE_LIMIT_MAX, WORKS_SOURCE } from '@/lib/works/config';
import { readWorksOpenBillings, readWorksOpenMe, worksOpenCodeOf } from '@/lib/works/openClient';
import type { WorksOpenRow } from '@/lib/works/openMap';
import type { BillingLineInput } from '@/lib/billing';

/**
 * firstoa-works billings 테이블(약 17만 행 — 복합기 등 IT 아닌 청구 포함 전부)을 it_billing_lines 입력으로 변환합니다.
 * 자산 매칭은 엑셀 업로드 때 쓰는 느슨한 "거래처명+기간 추정"(app/billing/actions.ts의
 * matchRentalSheetRow) 대신, billings.asset_id가 곧 firstoa-works assets.id(=우리
 * it_rental_list.sheet_row)라 100% 정확하게 매칭됩니다 — readWorksAssetRows가 만든
 * assetCodeById 맵을 그대로 받아 씁니다.
 *
 * 읽는 길은 스위치 lib/works/config.ts `WORKS_SOURCE.billing` 한 줄(설계 docs/tasks/2026-12-17-works-open-api.md §4 · §7 4단계):
 *  - 'db'   = 옛 길(ERP Supabase 를 service_role 열쇠로 — lib/works/client.ts)
 *  - 'open' = 읽기 전용 창구 /billings(열쇠 WORKS_OPEN_API_TOKEN) — 실패해도 **옛 길로 안 감**(오류로 멈춤)
 *
 * ★ 새 길 안전장치 — 창구의 청구 권한이 **전체 청구(billing)** 일 때만 읽음.
 *   'IT 청구만(billing.it)' 이면 창구가 IT 품목 청구만 주는데, 대조·반영(app/rentals/actions.ts buildSyncPlan)은
 *   "이번에 안 온 줄 = ERP 에서 지워진 줄"로 보고 지우므로 **복합기 등 IT 아닌 청구가 전부 지워짐**(설계 §4-1).
 *   그래서 그때는 아무것도 계산하지 않고 멈춤 → 사람이 경영지원에 권한을 확인(또는 설계 §4-2 지우기 나누기를 먼저 만듦).
 *   둘째 안전장치(지울 줄이 갑자기 많으면 멈춤)는 buildSyncPlan 에.
 */

export const WORKS_BILLING_SOURCE_ID = 'works-asset';

export type WorksBillingApiRow = {
  id: number;
  asset_id: number | null;
  billing_month: string | null; // 'YYYY-MM'
  amount: number | string | null;
  status: string | null;
};

/** 옛 길 select 칸(새 길은 openMap BILLING_OPEN_FIELDS 의 같은 다섯 칸) */
export const WORKS_BILLING_SELECT_COLS = ['id', 'asset_id', 'billing_month', 'amount', 'status'].join(',');

/** 새 길로 청구 전체를 읽는 시간 상한 — 반영(app/rentals/actions.ts WRITE_BUDGET_MS 200초)이 쓸 시간을 남기게 */
const OPEN_BILLING_READ_MS = 150_000;

/** 창구 청구 권한이 'IT 청구만' 일 때 — 화면 대조 창에 그대로 나감(값 없음) */
export const BILLING_IT_ONLY_MESSAGE =
  'ERP 읽기 열쇠의 청구 권한이 "IT 청구만"으로 바뀌어 대조·반영을 멈췄어요. 이대로 반영하면 복합기 등 IT 아닌 청구가 지워져요 — 아무것도 바꾸지 않았어요. 알려 주세요.';

/** billed/prepaid/overdue/consumable/free → 확정, suspended/merged → 취소(합계에서 빠짐) */
function mapStatus(worksStatus: string): string {
  return worksStatus === 'suspended' || worksStatus === 'merged' ? '취소' : '확정';
}

function lastDayOfMonth(yyyyMm: string): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${yyyyMm}-${String(last).padStart(2, '0')}`;
}

/** 창구 오류 code → 대조 창에 보일 쉬운 말(code 만 — 값·ERP 오류 글 없음) */
function openFailMessage(code: string): string {
  const why =
    code === 'works_timeout'
      ? '시간 초과'
      : code === 'works_no_key'
        ? '접속 설정 없음'
        : code === 'works_auth' || code === 'works_scope'
          ? '읽기 열쇠 거절'
          : code === 'works_column' || code === 'works_shape'
            ? '응답 모양이 달라짐'
            : code === 'works_too_many'
              ? '줄이 너무 많음'
              : '연결 실패';
  return `ERP 읽기 전용 창구에서 청구를 못 읽었어요(${why}) — 아무것도 바꾸지 않았어요. 잠시 뒤 다시 눌러 주세요.`;
}

/** 창구 줄(지금 모양 snake_case) → 옛 길과 같은 줄. 값 꼴이 다르면 일부만 돌려주지 않고 멈춤 */
export function openBillingRowOf(r: WorksOpenRow): WorksBillingApiRow {
  const id = r.id;
  const assetId = r.asset_id;
  const month = r.billing_month;
  const amount = r.amount;
  const status = r.status;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) throw new Error('bad_shape');
  if (assetId !== null && (typeof assetId !== 'number' || !Number.isSafeInteger(assetId))) throw new Error('bad_shape');
  if (month !== null && typeof month !== 'string') throw new Error('bad_shape');
  if (amount !== null && typeof amount !== 'number' && typeof amount !== 'string') throw new Error('bad_shape');
  if (status !== null && typeof status !== 'string') throw new Error('bad_shape');
  return { id, asset_id: assetId, billing_month: month, amount, status };
}

/**
 * 새 길로 청구 전체 — 권한이 전체 청구(billing)일 때만. 'IT 청구만' 이면 'it_only'(읽지 않음).
 * 비교 상자(lib/works/billingCompare.ts)와 대조·반영이 같이 씀.
 */
export async function readOpenBillingRows(
  deadlineAt: number,
): Promise<{ ok: true; rows: WorksBillingApiRow[]; pages: number } | { ok: false; reason: 'it_only' }> {
  const me = await readWorksOpenMe({ deadlineAt });
  if (!me.scopes.includes('billing')) return { ok: false, reason: 'it_only' };
  const read = await readWorksOpenBillings({ scopes: me.scopes, limit: WORKS_OPEN_PAGE_LIMIT_MAX, deadlineAt });
  return { ok: true, rows: read.rows.map(openBillingRowOf), pages: read.pages };
}

async function readBillingApiRows(): Promise<WorksBillingApiRow[]> {
  if (WORKS_SOURCE.billing !== 'open') {
    return fetchAllWorksRows<WorksBillingApiRow>('billings', WORKS_BILLING_SELECT_COLS);
  }
  let r: Awaited<ReturnType<typeof readOpenBillingRows>>;
  try {
    r = await readOpenBillingRows(Date.now() + OPEN_BILLING_READ_MS);
  } catch (e) {
    // 창구 오류는 openClient 가 이미 [works-open] 로그를 남김 — 여기선 줄 꼴 오류만
    const code = e instanceof Error && e.message === 'bad_shape' ? 'works_shape' : worksOpenCodeOf(e);
    if (code === 'works_shape') console.warn('[works-billing] open code=works_shape');
    throw new Error(openFailMessage(code));
  }
  if (!r.ok) {
    console.warn('[works-billing] open code=it_only');
    throw new Error(BILLING_IT_ONLY_MESSAGE);
  }
  return r.rows;
}

export type WorksBillingLine = BillingLineInput & { worksId: number };

/** firstoa-works billings 전체를 읽어 it_billing_lines 입력 배열로 변환합니다. */
export async function readWorksBillingLines(
  assetCodeById: Map<number, string>,
  vendorNameById: Map<number, string>,
): Promise<WorksBillingLine[]> {
  const apiRows = await readBillingApiRows();

  const result: WorksBillingLine[] = [];
  for (const r of apiRows) {
    const month = (r.billing_month ?? '').trim();
    if (!month) continue;

    const worksAssetId = r.asset_id;
    const assetId = worksAssetId !== null ? assetCodeById.get(worksAssetId) || null : null;
    const vendorName = worksAssetId !== null ? vendorNameById.get(worksAssetId) || '' : '';
    const worksStatus = (r.status ?? '').trim();

    result.push({
      worksId: r.id,
      sourceInvoiceId: WORKS_BILLING_SOURCE_ID,
      sourceLineId: String(r.id),
      assetId: assetId || null,
      rentalSheetRow: worksAssetId,
      vendorName,
      billingDate: `${month}-01`,
      periodStart: `${month}-01`,
      periodEnd: lastDayOfMonth(month),
      amount: Number(r.amount) || 0,
      status: mapStatus(worksStatus),
      allocationStatus: assetId ? 'confirmed' : 'needs_review',
      note: `firstoa-works 원본상태: ${worksStatus || '(없음)'}`,
    });
  }
  return result;
}
