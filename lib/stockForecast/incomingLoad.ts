import 'server-only';

/**
 * 들어올 예정(회수) 기기 — 읽기 한 곳(설계 docs/tasks/2026-12-10-incoming-forecast.md IN15·§5-3). **쓰기 0 · 시트 0**, Supabase 만.
 *   ① it_sales_confirms 철수·교체: 날짜 ≥ 오늘−30(또는 날짜 없음 · 처음 받은 지 30일 안) — 줄·lineKey 칸만(confirmLines RETURN_CONFIRM_LINES_SELECT,
 *      교체는 p_items 빼고) → needsDocLines 인 것만 doc 2차. 연락처·주소·임대료·payload 통째 안 읽음.
 *   ③ work: confirm_id·status·prep_event_id(누가 가는지 — 교체의 저장 연결 일정)
 *   직송·위탁 = listQuery.readDeliveryModes(payload 칸 몇 개) → 교체 = readDeliveryHints(확인서 목록·홈·출고 예정과 같은 함수),
 *      철수 = salesDeliveryHints + whoGoes(h, '')(철수는 출고 준비 일정과 안 이어져 저장값 없음 = 영업 제목 ★ 기본값 — IN3)
 *   반출 보고 = returnProgressSource.returnStateForConfirms(시험 아님 · id·report_date·confirm_ids·missing_units 만 — units jsonb 안 읽음)
 * 계산은 화면(incoming.ts buildIncoming — 화면이 가진 IT재고 items 로, 시트 추가 읽기 0). 이 파일은 결과를 보관하지 않음.
 * 로그는 code·개수만(Supabase details 에 행 값이 들어감). 1000줄 넘으면 페이지로, .in 은 200개씩.
 * IT 재고 상자(app/forecastActions getIncomingForecastData)와 영업웹 창구(lib/stockExport/serve — developer 2)가 부름.
 */
import { createAdminClient, SALES_CONFIRM_WORK_TABLE } from '@/lib/supabase/server';
import { nextBusinessDay } from '@/lib/businessDay';
import { whoGoes } from '@/lib/salesConfirms/deliveryMode';
import { kstTodayYmd, readDeliveryHints, readDeliveryModes, salesDeliveryHints } from '@/lib/salesConfirms/listQuery';
import { parseReturnConfirmRow, type ReturnConfirmRawRow } from '@/lib/withdrawal/confirmLines';
import { confirmCategoryOf, readReturnLinesByRange } from '@/lib/withdrawal/confirmSource';
import { returnStateForConfirms } from '@/lib/withdrawal/returnProgressSource';
import type { LatestMissing } from '@/lib/withdrawal/returnProgress';
import type { ReturnConfirmView } from '@/lib/withdrawal/types';
import { INCOMING_WINDOW_DAYS, incomingLinesOf, isBrokenSwapReason, type IncomingConfirm, type IncomingData, type IncomingReport } from './incoming';

type Supa = ReturnType<typeof createAdminClient>;

const CHUNK = 200;
const WORK_COLS = 'confirm_id,status,prep_event_id';

export type IncomingLoadResult = { ok: true; data: IncomingData } | { ok: false; error: string; missingTable?: true };

interface WorkRow {
  confirm_id: string;
  status: string | null;
  prep_event_id: string | null;
}

/** 표 없음 — 42P01/PGRST205 만 */
function isMissingTable(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === '42P01' || code === 'PGRST205';
}

function logFail(where: string, err: unknown) {
  console.warn(`[incoming] ${where} 실패`, (err as { code?: string } | null)?.code ?? 'unknown');
}

function chunks<T>(arr: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

async function readWork(supabase: Supa, ids: string[]): Promise<Map<string, WorkRow>> {
  const out = new Map<string, WorkRow>();
  for (const part of chunks(ids, CHUNK)) {
    const { data, error } = await supabase.from(SALES_CONFIRM_WORK_TABLE).select(WORK_COLS).in('confirm_id', part);
    if (error) throw error;
    for (const w of (data ?? []) as WorkRow[]) out.set(w.confirm_id, w);
  }
  return out;
}

/** ① 원문 조각 → (확인서 보기, 교체 사유 원문). 철수·교체 아니면 null */
function parseRow(r: ReturnConfirmRawRow): { view: ReturnConfirmView; brokenSwap: boolean } | null {
  const view = parseReturnConfirmRow(r, confirmCategoryOf);
  if (!view) return null;
  return { view, brokenSwap: view.type === '교체' && isBrokenSwapReason(r.p_reason, r.d_reason) };
}

/** 반출 보고 상태 → 화면으로 가는 칸만(안 들어옴 글 text 는 안 보냄 — 이유만) */
function reportOf(m: LatestMissing | undefined): IncomingReport | null {
  if (!m) return null;
  return {
    reportId: m.reportId,
    reportDate: m.reportDate,
    reports: m.reports,
    missing: m.missing.map((x) => ({ lineKey: x.lineKey, reason: x.reason })),
  };
}

/** IT 재고 상자·영업웹 창구용 들어올 예정 자료(쓰기 0·시트 0) */
export async function loadIncomingData(): Promise<IncomingLoadResult> {
  const today = kstTodayYmd();
  const from = shiftYmd(today, -INCOMING_WINDOW_DAYS);
  const seenIso = new Date(`${from}T00:00:00+09:00`).toISOString();
  try {
    const supabase = createAdminClient();
    const { rows, stats } = await readReturnLinesByRange({ from, noDateSeenSince: seenIso });

    // 영업에서 지운 것·IT 줄 없는 것은 안 보냄(어디에도 안 셈 — 전송량)
    const parsed = rows
      .map(parseRow)
      .filter((p): p is NonNullable<ReturnType<typeof parseRow>> => p !== null)
      .filter((p) => !p.view.salesDeleted)
      .map((p) => ({ ...p, lines: incomingLinesOf(p.view) }))
      .filter((p) => p.lines.length > 0);
    const ids = parsed.map((p) => p.view.id);

    const [work, modes, reports] = await Promise.all([
      readWork(supabase, ids),
      readDeliveryModes(supabase, ids),
      returnStateForConfirms(ids).then(
        (r) => ({ ok: true as const, ...r }),
        (err: unknown) => {
          logFail('반출 보고 읽기', err);
          return { ok: false as const };
        },
      ),
    ]);

    // ③ 취소는 안 보냄(C1 — 어디에도 안 보임)
    const live = parsed.filter((p) => String(work.get(p.view.id)?.status ?? '').trim() !== '취소');
    // 교체 = 확인서 목록·홈·출고 예정과 같은 함수(저장 연결 일정 제목·저장값). 철수는 이 함수가 따로 보는 종류라 건너뜀 → 아래에서 영업 칸으로
    const swaps = live.filter((p) => p.view.type === '교체').map((p) => ({ id: p.view.id, type: p.view.type }));
    const delivery = await readDeliveryHints(supabase, swaps, work, modes);

    const confirms: IncomingConfirm[] = live.map(({ view, brokenSwap, lines }) => {
      const mode = modes.map.get(view.id);
      let notOurs = false;
      if (!modes.failed) {
        notOurs =
          view.type === '교체'
            ? !!delivery.map.get(view.id)?.who.notOurs
            : whoGoes(salesDeliveryHints({ id: view.id, type: view.type }, mode?.fields), '').notOurs;
      }
      return {
        id: view.id,
        docNo: view.docNo,
        company: view.company,
        type: view.type,
        date: /^\d{4}-\d{2}-\d{2}$/.test(view.date) ? view.date : null,
        ver: view.ver,
        status: String(work.get(view.id)?.status ?? '').trim().slice(0, 20),
        salesDeleted: view.salesDeleted,
        direct: !!mode?.directShip,
        notOurs,
        brokenSwap,
        lines,
        report: reports.ok ? reportOf(reports.map.get(view.id)) : null,
      };
    });

    console.info(
      `[incoming] 확인서 ${confirms.length}장(읽음 ${stats.rows}·doc ${stats.docRows}, 약 ${Math.ceil(stats.bytes / 1024)}KB) · 반출 보고 ${reports.ok ? reports.stats.reports : '못 읽음'}`,
    );
    return {
      ok: true,
      data: {
        today,
        nextBusinessDay: nextBusinessDay(today),
        confirms,
        reportsFailed: !reports.ok,
        reportsColumnsMissing: reports.ok && reports.columnsMissing,
        modesFailed: modes.failed,
      },
    };
  } catch (err) {
    if (isMissingTable(err)) return { ok: false, missingTable: true, error: '영업 확인서 표가 아직 없어요 — SQL 실행이 필요해요.' };
    logFail('들어올 예정 읽기', err);
    return { ok: false, error: '들어올 예정(회수 기기)을 못 읽었어요. 잠시 뒤 🔄 다시 받기를 눌러 주세요.' };
  }
}
