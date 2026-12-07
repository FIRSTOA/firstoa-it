import 'server-only';
import { AS_SHEET_URL } from '@/lib/as/sheet';
import { createAdminClient, isSupabaseConfigured, ITAS_TICKETS_TABLE, ITAS_WORK_TABLE, STAFF_NAMES_TABLE } from '@/lib/supabase/server';
import { maybeSameCases, type LinkCand } from './link';
import { linkTimeOf } from './normalize';
import { checkWorkInput, compareHandling, isOpenForIt, matchResultOption, normSpace, workStatusOf } from './rules';
import type { CsCompare, CsHandling, ItasStatus, ItasTicketDetail, ItasWork, ItasWorkInput, SheetHandling } from './types';

/*
 * ITAS 처리 기록 읽기·쓰기 — 처리 표 it_itas_work 와 접수 줄의 has_work 한 칸만 씀(설계 「①'-7」 J18~J21 · K14).
 * CS 앱·'IT AS접수' 시트에는 아무것도 안 씀(호출 0). 접수 줄의 다른 칸은 가져오기(importer)만 씀.
 * 로그에는 code 만(행 값·details 없음). 연락처·주소는 loadItasDetail 의 응답에만 실림(상세 화면 전용).
 */

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null } | null | undefined;

class WorkDbError extends Error {
  constructor(readonly pgCode: string) {
    super('itas-work-db');
  }
}

export type ItasFail = { code: 'no_table' | 'db_error'; error: string };

function check(error: DbError): void {
  if (error) throw new WorkDbError(String(error.code ?? '?').slice(0, 12));
}

function failOf(err: unknown): ItasFail {
  const code = err instanceof WorkDbError ? err.pgCode : 'exception';
  if (code === '42P01' || code === 'PGRST205') return { code: 'no_table', error: 'ITAS 표가 아직 없어요 — SQL 을 먼저 실행해 주세요' };
  console.warn(`[itas-work] 실패(${code})`);
  return { code: 'db_error', error: `ITAS 처리 기록을 다루지 못했어요(오류 ${code}) — 잠시 뒤 다시 해 보세요` };
}

// ───────── 값 꺼내기 ─────────

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
function csHandlingOf(v: unknown): CsHandling {
  const o = isObj(v) ? v : {};
  return {
    handler: str(o.handler),
    result: str(o.result),
    handled: str(o.handled),
    start: str(o.start),
    end: str(o.end),
    extraCount: str(o.extraCount),
    linked: str(o.linked),
    csTransferAt: str(o.csTransferAt),
    csTransferBy: str(o.csTransferBy),
  };
}
function sheetHandlingOf(v: unknown): SheetHandling {
  const o = isObj(v) ? v : {};
  return { handler: str(o.handler), result: str(o.result), handled: str(o.handled) };
}
function baseAppOf(v: unknown): Partial<CsHandling> | undefined {
  if (!isObj(v)) return undefined;
  return { handler: str(v.handler), result: str(v.result), handled: str(v.handled), start: str(v.start), end: str(v.end) };
}
function baseSheetOf(v: unknown): Partial<SheetHandling> | undefined {
  if (!isObj(v)) return undefined;
  return { handler: str(v.handler), result: str(v.result), handled: str(v.handled) };
}

const STATUSES: readonly ItasStatus[] = ['대기', '처리중', '보류', '이관', '완료'];
function statusOf(v: unknown): ItasStatus {
  return STATUSES.includes(v as ItasStatus) ? (v as ItasStatus) : '대기';
}

// ───────── 줄 모양 ─────────

type WorkDbRow = {
  ticket_id: string;
  status: string;
  handler: string;
  start_hm: string;
  end_hm: string;
  result: string;
  handled: string;
  transfer_note: string;
  cs_base: unknown;
  first_opened_at: string | null;
  updated_at: string;
  updated_by: string;
};
const WORK_COLS = 'ticket_id, status, handler, start_hm, end_hm, result, handled, transfer_note, cs_base, first_opened_at, updated_at, updated_by';

function workFromRow(r: WorkDbRow): ItasWork {
  const base = isObj(r.cs_base) ? r.cs_base : {};
  return {
    ticketId: r.ticket_id,
    status: statusOf(r.status),
    handler: r.handler ?? '',
    startHm: r.start_hm ?? '',
    endHm: r.end_hm ?? '',
    result: r.result ?? '',
    handled: r.handled ?? '',
    transferNote: r.transfer_note ?? '',
    csBase: { app: baseAppOf(base.app), sheet: baseSheetOf(base.sheet) },
    firstOpenedAt: r.first_opened_at,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by ?? '',
  };
}

type TicketDbRow = {
  id: string;
  app_key: string | null;
  sheet_key: string | null;
  sheet_row_no: number | null;
  received_at: string;
  receipt_date: string;
  cs_type: string;
  cs_author: string;
  route: string;
  hanjo: string;
  vendor: string;
  lease_no: string;
  asset_no: string;
  serial: string;
  model: string;
  grade: string;
  region: string;
  title: string;
  symptom: string;
  summary: string;
  paid: string;
  notes: string;
  address: string;
  receiver_name: string;
  receiver_phone: string;
  photos: unknown;
  photo_count: number;
  cs_state: string;
  cs_done: boolean;
  cs_handling: unknown;
  sheet_handling: unknown;
  cs_sheet_row: number | null;
  cs_deleted: boolean;
  cs_not_it: boolean;
  sheet_gone: boolean;
  merged_into: string | null;
  link_rule: string;
  has_work: boolean;
};
const TICKET_COLS =
  'id, app_key, sheet_key, sheet_row_no, received_at, receipt_date, cs_type, cs_author, route, hanjo, vendor, lease_no, asset_no, serial, model, grade, region, title, symptom, summary, paid, notes, address, receiver_name, receiver_phone, photos, photo_count, cs_state, cs_done, cs_handling, sheet_handling, cs_sheet_row, cs_deleted, cs_not_it, sheet_gone, merged_into, link_rule, has_work';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ticketPath(id: string): string {
  return `/itas/${id}`;
}

/** 흡수된 줄이면 남은 줄 id(최대 4번 따라감 — 남은 줄이 또 흡수된 경우), 아니면 null */
async function followMerged(sb: Supa, mergedInto: string): Promise<string> {
  let cur = mergedInto;
  for (let i = 0; i < 4; i += 1) {
    const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select('merged_into').eq('id', cur).maybeSingle();
    check(error);
    const next = (data as { merged_into: string | null } | null)?.merged_into ?? null;
    if (!next) return cur;
    cur = next;
  }
  return cur;
}

function photosOf(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === 'string').slice(0, 12);
}

// ───────── 상세 읽기 ─────────

/**
 * 상세 한 건 — 흡수된 줄이면 남은 줄 주소로 넘김, 없으면 null, 표 문제면 failed.
 * (계약에 더한 것: DB 실패를 null 로 바꾸면 "접수 없음"으로 잘못 보여서 failed 모양을 더함)
 */
export async function loadItasDetail(
  id: string,
): Promise<{ redirectTo: string } | { ticket: ItasTicketDetail; work: ItasWork | null } | { failed: ItasFail } | null> {
  if (!UUID_RE.test(id ?? '')) return null;
  if (!isSupabaseConfigured()) return { failed: { code: 'db_error', error: 'Supabase 설정이 필요해요' } };
  try {
    const sb = createAdminClient();
    const tid = id.toLowerCase();
    const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select(TICKET_COLS).eq('id', tid).maybeSingle();
    check(error);
    const t = data as unknown as TicketDbRow | null;
    if (!t) return null;
    if (t.merged_into) return { redirectTo: ticketPath(await followMerged(sb, t.merged_into)) };

    const { data: wData, error: wErr } = await sb.from(ITAS_WORK_TABLE).select(WORK_COLS).eq('ticket_id', tid).maybeSingle();
    check(wErr);
    const wRow = wData as unknown as WorkDbRow | null;
    const work = wRow ? workFromRow(wRow) : null;

    const hasApp = !!t.app_key;
    const hasSheet = !!t.sheet_key;
    const sources: ItasTicketDetail['sources'] = hasApp && hasSheet ? 'both' : hasApp ? 'app' : 'sheet';
    const csHandling = hasApp ? csHandlingOf(t.cs_handling) : null;
    const sheetHandling = hasSheet ? sheetHandlingOf(t.sheet_handling) : null;
    const flag: ItasTicketDetail['flag'] = t.cs_deleted ? 'cs_deleted' : t.cs_not_it ? 'cs_not_it' : !hasApp && t.sheet_gone ? 'sheet_gone' : '';

    const ours = work
      ? { handler: work.handler, result: work.result, handled: work.handled, startHm: work.startHm, endHm: work.endHm }
      : null;
    const appCompare: CsCompare | null = hasApp ? compareHandling(ours, csHandling, work?.csBase.app, 'app') : null;
    const sheetCompare: CsCompare | null = hasSheet ? compareHandling(ours, sheetHandling, work?.csBase.sheet, 'sheet') : null;
    const compare: CsCompare = appCompare ?? sheetCompare ?? { state: 'none', fields: {} };

    const workBrief = work ? { status: work.status, handler: work.handler, result: work.result, updatedAt: work.updatedAt } : null;

    // "같은 건일 수 있어요" — 같은 접수일의 반대쪽만 줄(계산값, 저장 안 함)
    let maybeSame: string[] = [];
    if (sources !== 'both' && flag === '') {
      const { data: sameDay, error: sdErr } = await sb
        .from(ITAS_TICKETS_TABLE)
        .select('id, app_key, sheet_key, receipt_date, received_at, vendor, asset_no, serial, has_work, cs_deleted, cs_not_it, sheet_gone')
        .is('merged_into', null)
        .eq('receipt_date', t.receipt_date)
        .limit(1000);
      check(sdErr);
      type Day = {
        id: string;
        app_key: string | null;
        sheet_key: string | null;
        receipt_date: string;
        received_at: string;
        vendor: string;
        asset_no: string;
        serial: string;
        has_work: boolean;
        cs_deleted: boolean;
        cs_not_it: boolean;
        sheet_gone: boolean;
      };
      const cands: LinkCand[] = [];
      for (const d of (sameDay ?? []) as unknown as Day[]) {
        if (d.cs_deleted || d.cs_not_it || (!d.app_key && d.sheet_gone)) continue;
        if (d.app_key && d.sheet_key) continue;
        const side = d.app_key ? 'app' : 'sheet';
        cands.push({
          id: d.id,
          side,
          date: d.receipt_date,
          time: linkTimeOf(side, d.received_at),
          vendor: d.vendor ?? '',
          asset: d.asset_no ?? '',
          serial: d.serial ?? '',
          hasWork: d.has_work === true,
        });
      }
      maybeSame = maybeSameCases(cands).get(t.id) ?? [];
    }

    const row = {
      id: t.id,
      receivedAt: t.received_at,
      vendor: t.vendor ?? '',
      leaseNo: t.lease_no ?? '',
      region: t.region ?? '',
      summary: t.summary ?? '',
      csAuthor: t.cs_author ?? '',
      assetNo: t.asset_no ?? '',
      model: t.model ?? '',
      photoCount: Number(t.photo_count) || 0,
      csState: t.cs_state ?? '',
      csDone: t.cs_done === true,
      sources,
      flag,
    };
    const rowForRules = { flag, csDone: row.csDone };

    const sheetRowNo = Number.isInteger(t.sheet_row_no) && (t.sheet_row_no as number) > 0 ? (t.sheet_row_no as number) : null;
    const ticket: ItasTicketDetail = {
      ...row,
      isNew: (!work || !work.firstOpenedAt) && isOpenForIt(rowForRules, workBrief),
      maybeSame,
      work: workBrief,
      compare,
      title: t.title ?? '',
      symptom: t.symptom ?? '',
      notes: t.notes ?? '',
      paid: t.paid ?? '',
      serial: t.serial ?? '',
      grade: t.grade ?? '',
      hanjo: t.hanjo ?? '',
      route: t.route ?? '',
      address: t.address ?? '',
      receiverName: t.receiver_name ?? '',
      receiverPhone: t.receiver_phone ?? '',
      photos: photosOf(t.photos),
      csHandling,
      sheetHandling,
      appCompare,
      sheetCompare,
      csSheetRow: Number.isInteger(t.cs_sheet_row) ? (t.cs_sheet_row as number) : null,
      sheetRowNo,
      sheetUrl: hasSheet ? `${AS_SHEET_URL}${sheetRowNo ? `&range=A${sheetRowNo}` : ''}` : null,
      linkRule: t.link_rule === 'time' || t.link_rule === 'asset' ? t.link_rule : '',
    };
    return { ticket, work };
  } catch (err) {
    return { failed: failOf(err) };
  }
}

// ───────── 처음 열기 ─────────

/**
 * 처리 줄 열기 — 있으면 그대로, 없으면 K14 조건부로 접수 줄 has_work=true 를 켠 뒤(합쳐진 줄이면 0줄 → 남은 줄로 넘김)
 * CS 쪽 처리 칸 지금 값으로 시작값을 채워 만듦(J19 — 이미 처리된 건이 가짜 "다름"으로 안 뜨게 cs_base 도 같은 값).
 */
export async function openItasWork(
  id: string,
): Promise<{ ok: true; work: ItasWork } | { ok: false; redirectTo?: string; error: string; code?: 'no_table' | 'db_error' }> {
  if (!UUID_RE.test(id ?? '')) return { ok: false, error: '접수 번호가 올바르지 않아요' };
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase 설정이 필요해요', code: 'db_error' };
  try {
    const sb = createAdminClient();
    const tid = id.toLowerCase();
    const { data, error } = await sb
      .from(ITAS_TICKETS_TABLE)
      .select('id, merged_into, app_key, sheet_key, cs_handling, sheet_handling')
      .eq('id', tid)
      .maybeSingle();
    check(error);
    const t = data as unknown as {
      id: string;
      merged_into: string | null;
      app_key: string | null;
      sheet_key: string | null;
      cs_handling: unknown;
      sheet_handling: unknown;
    } | null;
    if (!t) return { ok: false, error: '접수를 찾을 수 없어요' };
    if (t.merged_into) return { ok: false, redirectTo: ticketPath(await followMerged(sb, t.merged_into)), error: '같은 접수로 합쳐졌어요' };

    const { data: wData, error: wErr } = await sb.from(ITAS_WORK_TABLE).select(WORK_COLS).eq('ticket_id', tid).maybeSingle();
    check(wErr);
    if (wData) return { ok: true, work: workFromRow(wData as unknown as WorkDbRow) };

    // K14 — 처음 열기: merged_into 가 비어 있을 때만 has_work=true (0줄이면 그 사이 합쳐졌거나 없어짐)
    const flip = await sb.from(ITAS_TICKETS_TABLE).update({ has_work: true }).eq('id', tid).is('merged_into', null).select('id');
    check(flip.error);
    if ((flip.data ?? []).length === 0) {
      const { data: again, error: aErr } = await sb.from(ITAS_TICKETS_TABLE).select('merged_into').eq('id', tid).maybeSingle();
      check(aErr);
      const mi = (again as { merged_into: string | null } | null)?.merged_into ?? null;
      if (mi) return { ok: false, redirectTo: ticketPath(await followMerged(sb, mi)), error: '같은 접수로 합쳐졌어요' };
      return { ok: false, error: '접수를 찾을 수 없어요' };
    }

    const app = t.app_key ? csHandlingOf(t.cs_handling) : null;
    const sheet = t.sheet_key ? sheetHandlingOf(t.sheet_handling) : null;
    const handler = normSpace(app?.handler) || normSpace(sheet?.handler);
    const result = matchResultOption(app?.result) || matchResultOption(sheet?.result);
    const handled = (app?.handled.trim() || sheet?.handled.trim() || '').replace(/\r\n?/g, '\n');
    const startHm = normSpace(app?.start);
    const endHm = normSpace(app?.end);
    const hm = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
    const start = hm.test(startHm) ? startHm : '';
    const end = hm.test(endHm) ? endHm : '';
    const csBase: Record<string, unknown> = {};
    if (app) csBase.app = { handler: app.handler, result: app.result, handled: app.handled, start: app.start, end: app.end };
    if (sheet) csBase.sheet = { handler: sheet.handler, result: sheet.result, handled: sheet.handled };

    const ins = await sb
      .from(ITAS_WORK_TABLE)
      .insert({
        ticket_id: tid,
        status: workStatusOf({ hold: false, result, startHm: start, endHm: end, handler: handler.slice(0, 20) }),
        handler: handler.slice(0, 20),
        start_hm: start,
        end_hm: end,
        result,
        handled: handled.slice(0, 2000),
        transfer_note: '',
        cs_base: csBase,
        first_opened_at: new Date().toISOString(),
        updated_by: '',
      })
      .select(WORK_COLS)
      .single();
    if (ins.error) {
      // 두 창이 동시에 처음 연 경우 — 먼저 만든 줄을 그대로 씀
      if (ins.error.code === '23505') {
        const { data: ex, error: exErr } = await sb.from(ITAS_WORK_TABLE).select(WORK_COLS).eq('ticket_id', tid).maybeSingle();
        check(exErr);
        if (ex) return { ok: true, work: workFromRow(ex as unknown as WorkDbRow) };
      }
      check(ins.error);
    }
    return { ok: true, work: workFromRow(ins.data as unknown as WorkDbRow) };
  } catch (err) {
    const f = failOf(err);
    return { ok: false, error: f.error, code: f.code };
  }
}

// ───────── 저장 ─────────

export type SaveItasFail = {
  ok: false;
  code: 'conflict' | 'invalid' | 'merged' | 'no_table' | 'db_error';
  error: string;
  redirectTo?: string;
};

function cleanInput(raw: ItasWorkInput): ItasWorkInput {
  const s = (v: unknown) => (typeof v === 'string' ? v.replace(/\u0000/g, '') : '');
  return {
    ticketId: s(raw?.ticketId),
    handler: s(raw?.handler),
    startHm: s(raw?.startHm),
    endHm: s(raw?.endHm),
    result: s(raw?.result),
    handled: s(raw?.handled).replace(/\r\n?/g, '\n'),
    transferNote: s(raw?.transferNote).replace(/\r\n?/g, '\n'),
    hold: raw?.hold === true,
    by: s(raw?.by),
  };
}

/**
 * 저장 — 칸 검사 → updated_at 조건부 update(DB 가 준 문자열 그대로 .eq) → cs_base·cs_unsent_at 을 그 순간 CS·시트 사본으로.
 * CS·시트 호출 0, revalidatePath 안 부름(돌려준 값으로 화면 갱신).
 */
export async function saveItasWork(
  input: ItasWorkInput,
  expectedUpdatedAt: string,
): Promise<{ ok: true; work: ItasWork } | SaveItasFail> {
  const inp = cleanInput(input);
  if (typeof expectedUpdatedAt !== 'string' || expectedUpdatedAt === '' || expectedUpdatedAt.length > 64) {
    return { ok: false, code: 'invalid', error: '저장 기준 시각이 올바르지 않아요 — 새로 보기를 눌러 주세요' };
  }
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  try {
    const sb = createAdminClient();
    const tid = inp.ticketId.toLowerCase();
    const [tRes, wRes, nRes] = await Promise.all([
      sb.from(ITAS_TICKETS_TABLE).select('id, merged_into, app_key, sheet_key, cs_handling, sheet_handling').eq('id', tid).maybeSingle(),
      sb.from(ITAS_WORK_TABLE).select('handler').eq('ticket_id', tid).maybeSingle(),
      sb.from(STAFF_NAMES_TABLE).select('name'),
    ]);
    check(tRes.error);
    check(wRes.error);
    check(nRes.error);
    const t = tRes.data as unknown as {
      id: string;
      merged_into: string | null;
      app_key: string | null;
      sheet_key: string | null;
      cs_handling: unknown;
      sheet_handling: unknown;
    } | null;
    if (!UUID_RE.test(inp.ticketId) || !t) return { ok: false, code: 'invalid', error: '접수를 찾을 수 없어요' };
    if (t.merged_into) {
      return { ok: false, code: 'merged', redirectTo: ticketPath(await followMerged(sb, t.merged_into)), error: '같은 접수로 합쳐졌어요 — 남은 접수에서 다시 열어 주세요' };
    }
    if (!wRes.data) return { ok: false, code: 'invalid', error: '처리 줄이 아직 없어요 — 화면을 새로 열어 주세요' };

    const names = ((nRes.data ?? []) as Array<{ name: string }>).map((r) => r.name);
    const keepHandler = (wRes.data as { handler: string }).handler ?? '';
    const bad = checkWorkInput(inp, names, { handler: keepHandler });
    if (bad) return { ok: false, code: 'invalid', error: bad };

    const handler = normSpace(inp.handler);
    const result = normSpace(inp.result);
    const startHm = normSpace(inp.startHm);
    const endHm = normSpace(inp.endHm);
    const handled = inp.handled.trim();
    const status = workStatusOf({ hold: inp.hold, result, startHm, endHm, handler });

    // 지금 CS·시트 처리 칸 = 새 base. 우리 값이 그쪽과 다르면 "아직 안 보낸 변경"
    const app = t.app_key ? csHandlingOf(t.cs_handling) : null;
    const sheet = t.sheet_key ? sheetHandlingOf(t.sheet_handling) : null;
    const ours = { handler, result, handled, startHm, endHm };
    const unsent =
      (app !== null && compareHandling(ours, app, app, 'app').state === 'ours') ||
      (sheet !== null && compareHandling(ours, sheet, sheet, 'sheet').state === 'ours');
    const csBase: Record<string, unknown> = {};
    if (app) csBase.app = { handler: app.handler, result: app.result, handled: app.handled, start: app.start, end: app.end };
    if (sheet) csBase.sheet = { handler: sheet.handler, result: sheet.result, handled: sheet.handled };

    const upd = await sb
      .from(ITAS_WORK_TABLE)
      .update({
        status,
        handler,
        start_hm: startHm,
        end_hm: endHm,
        result,
        handled,
        transfer_note: inp.transferNote.trim(),
        cs_base: csBase,
        cs_unsent_at: unsent ? new Date().toISOString() : null,
        updated_by: normSpace(inp.by),
      })
      .eq('ticket_id', tid)
      .eq('updated_at', expectedUpdatedAt)
      .select(WORK_COLS);
    check(upd.error);
    const rows = (upd.data ?? []) as unknown as WorkDbRow[];
    if (rows.length === 0) {
      return { ok: false, code: 'conflict', error: '다른 사람이 먼저 저장했어요 — [새로 보기]를 눌러 최신 값을 확인한 뒤 다시 저장해 주세요' };
    }
    return { ok: true, work: workFromRow(rows[0]) };
  } catch (err) {
    const f = failOf(err);
    return { ok: false, code: f.code, error: f.error };
  }
}
