import 'server-only';

/**
 * 출고 예정 반영 재고 — 영업 확인서 읽기(설계 2026-12-02-asset-history-spec-forecast Y9). **쓰기 0**, 시트 0, Supabase 만.
 *   ① it_sales_confirms: id·doc_no·type·company·delivery_date·items·replace_info->after·sales_state 만(연락처·주소·payload 통째 안 읽음)
 *      대상 = type 납품·교체·'' 이고 (납품일 ≥ 오늘−14 또는 (납품일 없음 · 처음 받은 지 60일 안))
 *   ③ work: confirm_id·status·prep_event_id  ④ units: 칸 계산에 드는 칸만(confirm_id·slot_key·unit_no·asset_id·extra->added)
 *   직송 = listQuery.readDeliveryModes(payload 세 칸 + 손 제목만) · 완료 보고 = it_prep_reports event_id·sent_at(보낸 것만) · ⑤ 'main' 마지막 성공.
 *   상대방이 가는 건(notOurs, 2026-12-10 DM10) = listQuery.readDeliveryHints(확인서 목록·홈과 같은 함수 — 저장 연결 일정 제목·저장값).
 * 칸 계산은 slots.ts(완료 보고·목록과 같은 칸 — 교체는 교체 후 기기만). 영업 품목 설치장소·임대료는 화면으로 안 보냄.
 * 로그는 code 만(Supabase details 에 행 값이 들어감). 1000줄 잘림 → 페이지로 끝까지, .in 은 200개씩.
 */
import {
  SALES_CONFIRMS_TABLE,
  SALES_CONFIRM_UNITS_TABLE,
  SALES_CONFIRM_WORK_TABLE,
  createAdminClient,
} from '@/lib/supabase/server';
import { nextBusinessDay } from '@/lib/businessDay';
import { itemKind } from '@/lib/salesConfirms/itemKind';
import { isMissingSalesColumn, kstTodayYmd, readDeliveryHints, readDeliveryModes, readImportStateRow } from '@/lib/salesConfirms/listQuery';
import { buildSlotLines, slotItems, toSalesItems, unitRowFromDb } from '@/lib/salesConfirms/slots';
import { SALES_STATE_DELETED, type SalesUnitRow } from '@/lib/salesConfirms/types';
import type { ForecastConfirm, ForecastData, ForecastLine } from './types';

type Supa = ReturnType<typeof createAdminClient>;

const PREP_REPORTS_TABLE = 'it_prep_reports'; // 출고 준비 완료 보고(읽기만 — prepLink.ts 와 같은 표)
const CHUNK = 200;
/** 납품일이 지난 건을 몇 날까지 읽나(forecast.ts PAST_DAYS 와 같음 — "출고 표시 없음" 목록) */
const PAST_DAYS = 14;
/** 납품일 없는 건은 처음 받은 지 이 날수 안만 */
const NO_DATE_DAYS = 60;
/** 영업에서 지웠어도 목록에 남기는 처리여부(forecast.ts DELETED_TOUCHED 와 같음) — 나머지 지운 건은 안 보냄 */
const DELETED_KEEP: readonly string[] = ['준비중', '준비완료', '보류'];

const CONFIRM_COLS = 'id,doc_no,type,company,delivery_date,items,replace_after:replace_info->after,sales_state';
const WORK_COLS = 'confirm_id,status,prep_event_id';
const UNIT_COLS_BASE = 'confirm_id,slot_key,unit_no,asset_id';
const UNIT_COLS_FULL = `${UNIT_COLS_BASE},added:extra->added`;

interface ConfirmRow {
  id: string;
  doc_no: string | null;
  type: string | null;
  company: string | null;
  delivery_date: string | null;
  items: unknown;
  replace_after: unknown;
  sales_state: string | null;
}
interface WorkRow {
  confirm_id: string;
  status: string | null;
  prep_event_id: string | null;
}
interface UnitRow {
  confirm_id: string;
  slot_key: string | null;
  unit_no: number | null;
  asset_id: string | null;
  added?: unknown;
}

export type ForecastLoadResult = { ok: true; data: ForecastData } | { ok: false; error: string; missingTable?: true };

/** 표 없음 — 42P01/PGRST205 만(권한 오류·칸 없음을 "표 없음"으로 보지 않음) */
function isMissingTable(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === '42P01' || code === 'PGRST205';
}

function logFail(where: string, err: unknown) {
  console.warn(`[stock-forecast] ${where} 실패`, (err as { code?: string } | null)?.code ?? 'unknown');
}

function chunks<T>(arr: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

async function readAllPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const str = (v: unknown, max = 300): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '').slice(0, max);

async function readConfirms(supabase: Supa, today: string): Promise<ConfirmRow[]> {
  const cutoff = shiftYmd(today, -PAST_DAYS);
  const seenIso = new Date(`${shiftYmd(today, -NO_DATE_DAYS)}T00:00:00+09:00`).toISOString();
  return readAllPages<ConfirmRow>((from, to) =>
    supabase
      .from(SALES_CONFIRMS_TABLE)
      .select(CONFIRM_COLS)
      // 납품·교체·''(옛 원문 = 납품)만 — 유지보수·소프트웨어·판매·철수·이전은 재고에서 기기가 안 나감(Y2·Y3)
      .filter('type', 'in', '("납품","교체","")')
      .or(`delivery_date.gte.${cutoff},and(delivery_date.is.null,first_seen_at.gte.${seenIso})`)
      .order('id')
      .range(from, to) as unknown as PromiseLike<{ data: ConfirmRow[] | null; error: unknown }>,
  );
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

/**
 * ④ 칸 — 블록 A 전(extra 없음)이면 extra 없이 다시(`＋ 줄 추가` 칸만 못 셈). 그 밖의 오류는 칸 없이 짐작으로(unitsReady false — 화면 띠).
 */
async function readUnits(
  supabase: Supa,
  ids: string[],
): Promise<{ map: Map<string, SalesUnitRow[]>; unitsReady: boolean; addedLinesKnown: boolean }> {
  const run = async (full: boolean) => {
    const out = new Map<string, SalesUnitRow[]>();
    for (const part of chunks(ids, CHUNK)) {
      const rows = await readAllPages<UnitRow>((from, to) =>
        supabase
          .from(SALES_CONFIRM_UNITS_TABLE)
          .select(full ? UNIT_COLS_FULL : UNIT_COLS_BASE)
          .in('confirm_id', part)
          .order('confirm_id')
          .order('slot_key')
          .order('unit_no')
          .range(from, to) as unknown as PromiseLike<{ data: UnitRow[] | null; error: unknown }>,
      );
      for (const r of rows) {
        // slots.ts 칸 계산이 읽는 칸만 채움(나머지는 빈 값)
        const u = unitRowFromDb({
          slot_key: r.slot_key,
          unit_no: r.unit_no,
          asset_id: r.asset_id,
          extra: r.added === true || r.added === 'true' ? { added: true } : {},
        });
        const list = out.get(r.confirm_id);
        if (list) list.push(u);
        else out.set(r.confirm_id, [u]);
      }
    }
    return out;
  };
  try {
    return { map: await run(true), unitsReady: true, addedLinesKnown: true };
  } catch (err) {
    if (isMissingSalesColumn(err)) {
      try {
        return { map: await run(false), unitsReady: true, addedLinesKnown: false };
      } catch (err2) {
        logFail('④ 칸 읽기(extra 없이)', err2);
        return { map: new Map(), unitsReady: false, addedLinesKnown: false };
      }
    }
    logFail('④ 칸 읽기', err);
    return { map: new Map(), unitsReady: false, addedLinesKnown: false };
  }
}

/** 이미 보낸 완료 보고의 일정 id */
async function readSentEvents(supabase: Supa, eventIds: string[]): Promise<Set<string>> {
  const sent = new Set<string>();
  for (const part of chunks(eventIds, CHUNK)) {
    const { data, error } = await supabase.from(PREP_REPORTS_TABLE).select('event_id,sent_at').in('event_id', part).not('sent_at', 'is', null);
    if (error) throw error;
    for (const r of (data ?? []) as { event_id: string; sent_at: string | null }[]) if (r.sent_at) sent.add(r.event_id);
  }
  return sent;
}

/** 확인서 한 건 → 품목 줄(칸 계산 끝낸 것). 유지보수·소프트웨어 줄은 칸 없이 수량만 */
function linesOf(c: ConfirmRow, units: readonly SalesUnitRow[]): ForecastLine[] {
  const items = slotItems({ items: toSalesItems(c.items), replaceInfo: { before: null, after: c.replace_after ?? null } });
  const { lines } = buildSlotLines(items, units);
  return lines.map((l) => {
    const k = itemKind(l.item.cat);
    const kind: ForecastLine['kind'] = k === 'device' ? 'device' : k === 'monitor' ? 'monitor' : 'other';
    const withSlots = k === 'device' || k === 'monitor' || k === 'other';
    return {
      cat: l.item.cat,
      kind,
      model: str(l.item.model),
      maker: str(l.item.maker, 100),
      state: str(l.item.state, 50),
      spec: l.item.spec ?? {},
      extraText: Object.values(l.item.specExtra ?? {})
        .map((v) => str(v, 200))
        .filter(Boolean)
        .join(' / '),
      qty: l.item.qty,
      slots: withSlots ? l.slots.map((s) => ({ unitNo: s.unitNo, assetId: str(s.unit?.assetId ?? '', 100) })) : [],
    };
  });
}

/** IT 재고 리스트 상자용 영업 확인서 자료(쓰기 0) */
export async function loadStockForecastData(): Promise<ForecastLoadResult> {
  const today = kstTodayYmd();
  try {
    const supabase = createAdminClient();
    const confirmRows = await readConfirms(supabase, today);
    const ids = confirmRows.map((c) => c.id);
    const [work, units, modes, importState] = await Promise.all([
      readWork(supabase, ids),
      readUnits(supabase, ids),
      readDeliveryModes(supabase, ids),
      readImportStateRow(supabase),
    ]);
    const eventIds = [...new Set([...work.values()].map((w) => w.prep_event_id).filter((v): v is string => !!v))];
    // 누가 가는지 — ① 칸은 위에서 읽은 것 그대로(pre), 연결 일정 제목·저장값만 더 읽음. 못 읽으면 영업 제목 기본값(로그 code)
    const [sent, delivery] = await Promise.all([
      readSentEvents(supabase, eventIds),
      readDeliveryHints(
        supabase,
        confirmRows.map((c) => ({ id: c.id, type: c.type })),
        work,
        modes,
      ),
    ]);

    const confirms: ForecastConfirm[] = [];
    for (const c of confirmRows) {
      const w = work.get(c.id);
      const status = str(w?.status ?? '', 20);
      const salesDeleted = str(c.sales_state) === SALES_STATE_DELETED;
      // 지웠고 IT가 손대지 않은 건은 어디에도 안 보이므로 안 보냄(전송량)
      if (salesDeleted && !DELETED_KEEP.includes(status)) continue;
      confirms.push({
        id: c.id,
        docNo: str(c.doc_no, 100),
        company: str(c.company, 200),
        type: str(c.type, 20),
        deliveryDate: typeof c.delivery_date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(c.delivery_date) ? c.delivery_date.slice(0, 10) : null,
        status,
        directShip: !!modes.map.get(c.id)?.directShip,
        notOurs: !!delivery.map.get(c.id)?.who.notOurs,
        reportSent: !!w?.prep_event_id && sent.has(w.prep_event_id),
        salesDeleted,
        lines: linesOf(c, units.map.get(c.id) ?? []),
      });
    }
    return {
      ok: true,
      data: {
        today,
        nextBusinessDay: nextBusinessDay(today),
        confirms,
        importedAt: importState?.lastSuccessAt ?? null,
        modesFailed: modes.failed,
        unitsReady: units.unitsReady,
        addedLinesKnown: units.addedLinesKnown,
      },
    };
  } catch (err) {
    if (isMissingTable(err)) return { ok: false, missingTable: true, error: '영업 확인서 표가 아직 없어요 — SQL 실행이 필요해요.' };
    logFail('영업 확인서 읽기', err);
    return { ok: false, error: '영업 확인서를 못 읽었어요. 잠시 뒤 🔄 다시 받기를 눌러 주세요.' };
  }
}
