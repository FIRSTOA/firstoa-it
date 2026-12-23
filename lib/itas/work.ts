import 'server-only';
import { AS_SHEET_URL } from '@/lib/as/sheet';
import { createAdminClient, isSupabaseConfigured, ITAS_TICKETS_TABLE, ITAS_WORK_TABLE, STAFF_NAMES_TABLE } from '@/lib/supabase/server';
import { maybeSameCases, type LinkCand } from './link';
import { linkTimeOf, storedCsHandlingOf } from './normalize';
import { readItasPush, readItasPushAck } from './push';
import {
  PUSH_FIELDS,
  baseFor,
  effectivePushMode,
  emptyPushView,
  hasMaskedPhone,
  isTestVendor,
  nextBaseOnSave,
  type ItasTicketDetailFull,
  type PushValues,
} from './pushPlan';
import {
  checkWorkInput,
  compareHandling,
  csSideOf,
  hmKey,
  isMissingCsSheetKeyError,
  isOpenForIt,
  matchResultOption,
  normSpace,
  workStatusOf,
} from './rules';
import type { CsCompare, CsHandling, ItasStatus, ItasWork, ItasWorkInput, SheetHandling, StoredCsHandling } from './types';

/*
 * ITAS 처리 기록 읽기·쓰기 — 처리 표 it_itas_work 와 접수 줄의 has_work 한 칸만 씀(설계 「①'-7」 J18~J21 · K14).
 * CS 앱·'IT AS접수' 시트에는 아무것도 안 씀(호출 0 — CS 로 보내기는 lib/itas/push.ts 한 길, 저장 액션이 after() 로 부름).
 * 접수 줄의 다른 칸은 가져오기(importer)만 씀. 보내기 표(it_itas_push)는 읽기만(기준값 ack·상자 — push.ts 의 읽기 함수로, C13).
 * ② 기준값(M31·C5): 저장할 때 칸마다 "우리 값 == 저장 직전 CS 사본"인 칸만 기준을 옮김(nextBaseOnSave), "더 나중" 비교는 pushPlan.baseFor 한 곳.
 * 로그에는 code 만(행 값·details 없음). 연락처·주소는 loadItasDetail 의 응답에만 실림(상세 화면 전용).
 */

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null; message?: string | null; details?: string | null; hint?: string | null } | null | undefined;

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
/** 저장된 cs_handling(null = 모름) → 화면 CsHandling(모름은 '' — 어느 칸이 모름인지는 csUnknown 으로 따로) */
function csHandlingOf(s: StoredCsHandling): CsHandling {
  return {
    handler: s.handler ?? '',
    result: s.result ?? '',
    handled: s.handled ?? '',
    start: s.start ?? '',
    end: s.end ?? '',
    extraCount: s.extraCount ?? '',
    linked: s.linked ?? '',
    csTransferAt: s.csTransferAt,
    csTransferBy: s.csTransferBy,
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
const SHEET_BASE_FIELDS = ['handler', 'result', 'handled'] as const;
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
  /** 블록 A2 — A2 전 DB 면 selectTicketRow 가 null 로 채움 */
  cs_sheet_key: string | null;
};
const TICKET_COLS =
  'id, app_key, sheet_key, sheet_row_no, received_at, receipt_date, cs_type, cs_author, route, hanjo, vendor, lease_no, asset_no, serial, model, grade, region, title, symptom, summary, paid, notes, address, receiver_name, receiver_phone, photos, photo_count, cs_state, cs_done, cs_handling, sheet_handling, cs_sheet_row, cs_deleted, cs_not_it, sheet_gone, merged_into, link_rule, has_work';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 접수 한 줄 읽기 — cols + cs_sheet_key(블록 A2). A2 전 DB(칸 없음 — 42703/PGRST204 + 칸 이름)면 cs_sheet_key 없이 다시 읽고 null 로.
 * 권한 오류 등 그 밖 오류는 그대로 던짐(칸 없음으로 보지 않음).
 */
async function selectTicketRow<T extends { cs_sheet_key: string | null }>(sb: Supa, id: string, cols: string): Promise<T | null> {
  const first = await sb.from(ITAS_TICKETS_TABLE).select(`${cols}, cs_sheet_key`).eq('id', id).maybeSingle();
  if (first.error && isMissingCsSheetKeyError(first.error)) {
    const again = await sb.from(ITAS_TICKETS_TABLE).select(cols).eq('id', id).maybeSingle();
    check(again.error);
    return again.data ? ({ ...(again.data as object), cs_sheet_key: null } as unknown as T) : null;
  }
  check(first.error);
  if (!first.data) return null;
  const row = first.data as unknown as T;
  return { ...row, cs_sheet_key: typeof row.cs_sheet_key === 'string' ? row.cs_sheet_key : null };
}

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
 * ②: CS 쪽 = 창구 열쇠(앱·원격 탭)가 있으면 cs_handling(null = 모름 → csUnknown), 기준값 = baseFor(처리 줄 cs_base.app, 보내기 ack).
 *     누적 시트는 따로(sheetCompare — 숫자엔 안 셈, Q4). push = 보내기 상자(held 포함 — 상세 응답에만, C10).
 */
export async function loadItasDetail(
  id: string,
): Promise<{ redirectTo: string } | { ticket: ItasTicketDetailFull; work: ItasWork | null } | { failed: ItasFail } | null> {
  if (!UUID_RE.test(id ?? '')) return null;
  if (!isSupabaseConfigured()) return { failed: { code: 'db_error', error: 'Supabase 설정이 필요해요' } };
  try {
    const sb = createAdminClient();
    const tid = id.toLowerCase();
    const t = await selectTicketRow<TicketDbRow>(sb, tid, TICKET_COLS);
    if (!t) return null;
    if (t.merged_into) return { redirectTo: ticketPath(await followMerged(sb, t.merged_into)) };

    const { data: wData, error: wErr } = await sb.from(ITAS_WORK_TABLE).select(WORK_COLS).eq('ticket_id', tid).maybeSingle();
    check(wErr);
    const wRow = wData as unknown as WorkDbRow | null;
    const work = wRow ? workFromRow(wRow) : null;

    const hasApp = !!t.app_key;
    const hasLedger = !!t.sheet_key; // 누적 시트('IT AS접수') 열쇠
    const hasRemote = !!t.cs_sheet_key; // 창구 원격 탭 열쇠(M16)
    const hasWindow = hasApp || hasRemote;
    const sources: ItasTicketDetailFull['sources'] = hasApp && (hasLedger || hasRemote) ? 'both' : hasApp ? 'app' : 'sheet';
    const stored = storedCsHandlingOf(t.cs_handling);
    const csHandling = hasWindow ? csHandlingOf(stored) : null;
    const csUnknown = hasWindow ? PUSH_FIELDS.filter((f) => stored[f] === null) : [];
    const sheetHandling = hasLedger ? sheetHandlingOf(t.sheet_handling) : null;
    // 누적 사라짐(K9)은 창구 열쇠도 없는 시트만 접수에서만(§5-2)
    const flag: ItasTicketDetailFull['flag'] = t.cs_deleted ? 'cs_deleted' : t.cs_not_it ? 'cs_not_it' : !hasWindow && t.sheet_gone ? 'sheet_gone' : '';

    // 보내기 상자(상세 — held 포함) + 기준값 ack(서버 안에서만)
    const pushMap = await readItasPush([tid], { withHeld: true });
    let push = pushMap.get(tid) ?? null;
    const mode = effectivePushMode();
    if (mode === 'test' && push && push.state === '' && !isTestVendor(t.vendor)) push = emptyPushView('test_only', mode);
    const ackInfo = work ? (await readItasPushAck(sb, [tid])).get(tid) ?? null : null;

    const side = csSideOf({ appKey: t.app_key, csSheetKey: t.cs_sheet_key, sheetKey: t.sheet_key, csHandling: stored, sheetHandling });
    const ours = work
      ? { handler: work.handler, result: work.result, handled: work.handled, startHm: work.startHm, endHm: work.endHm }
      : null;
    const appBase = baseFor(work ? { csBase: { app: work.csBase.app }, updatedAt: work.updatedAt } : null, ackInfo ? { ack: ackInfo.ack, ackAt: ackInfo.ackAt } : null);
    const appCompare: CsCompare | null = side.side === 'app' ? compareHandling(ours, side.handling, appBase, 'app', { fromSheet: side.fromSheet }) : null;
    const sheetCompare: CsCompare | null = hasLedger ? compareHandling(ours, sheetHandling, work?.csBase.sheet, 'sheet') : null;
    const compare: CsCompare = appCompare ?? sheetCompare ?? { state: 'none', fields: {} };

    const workBrief = work
      ? { status: work.status, handler: work.handler, result: work.result, updatedAt: work.updatedAt, humanSaved: work.updatedBy !== '' }
      : null;

    // "같은 건일 수 있어요" — 같은 접수일의 반대쪽 줄(앱 열쇠 있는 줄 ↔ 없는 줄 — 2026-12-10 묶음 줄도, 목록 listQuery 와 같게). 계산값, 저장 안 함
    let maybeSame: string[] = [];
    if (flag === '') {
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
    const linkRule: ItasTicketDetailFull['linkRule'] =
      t.link_rule === 'time' || t.link_rule === 'asset' || t.link_rule === 'cs' ? t.link_rule : '';
    const ticket: ItasTicketDetailFull = {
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
      csType: t.cs_type ?? '',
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
      sheetUrl: hasLedger && AS_SHEET_URL ? `${AS_SHEET_URL}${sheetRowNo ? `&range=A${sheetRowNo}` : ''}` : null,
      linkRule,
      push,
      csFreshAt: hasWindow ? stored._freshAt : null,
      csStale: hasWindow && stored._stale,
      sheetState: hasWindow ? stored.sheetState : '',
      csSheetKey: t.cs_sheet_key,
      csUnknown,
    };
    return { ticket, work };
  } catch (err) {
    return { failed: failOf(err) };
  }
}

// ───────── 처음 열기 ─────────

/**
 * 처리 줄 열기 — 있으면 그대로, 없으면 K14 조건부로 접수 줄 has_work=true 를 켠 뒤(합쳐진 줄이면 0줄 → 남은 줄로 넘김)
 * 시작값을 채워 만듦(J19 — 이미 처리된 건이 가짜 "다름"으로 안 뜨게).
 * ② M47: 시작값 = 창구 값(cs_handling — 모름(null) 칸은 빈칸) 먼저, 빈 칸만 누적 시트 값. 기준값 cs_base.app 은 **창구 값만**
 *   (누적 값으로 채운 칸의 기준은 '' → 첫 저장 때 "우리가 바꿈"으로 CS 에 감 — CS 가 이미 같으면 '같음').
 *   C6: 누적 시트 값에 가린 번호 꼴(****)이 있으면 그 칸은 시작값으로 안 씀(보내면 CS 가 거절). 창구 값은 CS 와 같으니 그대로(안 바꾸면 안 보냄).
 */
export async function openItasWork(
  id: string,
): Promise<{ ok: true; work: ItasWork } | { ok: false; redirectTo?: string; error: string; code?: 'no_table' | 'db_error' }> {
  if (!UUID_RE.test(id ?? '')) return { ok: false, error: '접수 번호가 올바르지 않아요' };
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase 설정이 필요해요', code: 'db_error' };
  try {
    const sb = createAdminClient();
    const tid = id.toLowerCase();
    const t = await selectTicketRow<{
      id: string;
      merged_into: string | null;
      app_key: string | null;
      sheet_key: string | null;
      cs_handling: unknown;
      sheet_handling: unknown;
      cs_sheet_key: string | null;
    }>(sb, tid, 'id, merged_into, app_key, sheet_key, cs_handling, sheet_handling');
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

    // 창구(앱·원격 탭) 값 — null = 모름. 창구 열쇠가 없으면(누적만 접수) 없음
    const win = t.app_key || t.cs_sheet_key ? storedCsHandlingOf(t.cs_handling) : null;
    const sheet = t.sheet_key ? sheetHandlingOf(t.sheet_handling) : null;
    const ledgerOk = (v: string): string => (v && !hasMaskedPhone(v) ? v : ''); // C6 — 누적 값의 가린 번호 꼴은 안 씀
    const handler = normSpace(win?.handler) || ledgerOk(normSpace(sheet?.handler));
    const result = matchResultOption(win?.result) || matchResultOption(ledgerOk(normSpace(sheet?.result)));
    const handled = ((win?.handled ?? '').trim() || ledgerOk((sheet?.handled ?? '').trim())).replace(/\r\n?/g, '\n');
    const hm = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
    const startHm = hmKey(win?.start);
    const endHm = hmKey(win?.end);
    const start = hm.test(startHm) ? startHm : '';
    const end = hm.test(endHm) ? endHm : '';
    const csBase: Record<string, unknown> = {};
    // 기준값 = 창구 값만(모름 → ''), M47
    if (win) csBase.app = { handler: win.handler ?? '', result: win.result ?? '', handled: win.handled ?? '', start: win.start ?? '', end: win.end ?? '' };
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
 * 저장 — 칸 검사 → updated_at 조건부 update(DB 가 준 문자열 그대로 .eq).
 * 기준값(M31·C5 — 예전의 "저장마다 기준을 CS·시트 사본으로 통째 교체"는 없앰: CS 사람이 고친 칸을 "우리가 바꾼 것"으로 보고 저절로 덮었음):
 *   칸마다 "우리 값 == 저장 직전 CS 사본"인 칸만 기준을 그 값으로 옮기고, 바꾼 칸·보류 칸·CS 모름 칸은 옛 기준 유지(nextBaseOnSave).
 *   옛 기준 = baseFor(처리 줄 cs_base.app, 보내기 ack — "더 나중" 비교는 그 함수 한 곳). 누적 시트 쪽(cs_base.sheet)도 같은 규칙(세 칸).
 * cs_unsent_at 은 지금처럼 저장 때만(M38). CS·시트 호출 0, 보내기 표 쓰기 0(C13 — 차례는 액션이 queueItasPush), revalidatePath 안 부름.
 */
export async function saveItasWork(
  input: ItasWorkInput,
  expectedUpdatedAt: string,
): Promise<{ ok: true; work: ItasWork; filledHandler: string } | SaveItasFail> {
  const inp = cleanInput(input);
  if (typeof expectedUpdatedAt !== 'string' || expectedUpdatedAt === '' || expectedUpdatedAt.length > 64) {
    return { ok: false, code: 'invalid', error: '저장 기준 시각이 올바르지 않아요 — 새로 보기를 눌러 주세요' };
  }
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  try {
    const sb = createAdminClient();
    const tid = inp.ticketId.toLowerCase();
    if (!UUID_RE.test(inp.ticketId)) return { ok: false, code: 'invalid', error: '접수를 찾을 수 없어요' };
    const [t, wRes, nRes] = await Promise.all([
      selectTicketRow<{
        id: string;
        merged_into: string | null;
        app_key: string | null;
        sheet_key: string | null;
        cs_handling: unknown;
        sheet_handling: unknown;
        cs_sheet_key: string | null;
      }>(sb, tid, 'id, merged_into, app_key, sheet_key, cs_handling, sheet_handling'),
      sb.from(ITAS_WORK_TABLE).select('handler, cs_base, updated_at').eq('ticket_id', tid).maybeSingle(),
      sb.from(STAFF_NAMES_TABLE).select('name'),
    ]);
    check(wRes.error);
    check(nRes.error);
    if (!t) return { ok: false, code: 'invalid', error: '접수를 찾을 수 없어요' };
    if (t.merged_into) {
      return { ok: false, code: 'merged', redirectTo: ticketPath(await followMerged(sb, t.merged_into)), error: '같은 접수로 합쳐졌어요 — 남은 접수에서 다시 열어 주세요' };
    }
    const wNow = wRes.data as { handler: string; cs_base: unknown; updated_at: string } | null;
    if (!wNow) return { ok: false, code: 'invalid', error: '처리 줄이 아직 없어요 — 화면을 새로 열어 주세요' };

    const names = ((nRes.data ?? []) as Array<{ name: string }>).map((r) => r.name);
    const bad = checkWorkInput(inp, names, { handler: wNow.handler ?? '' });
    if (bad) return { ok: false, code: 'invalid', error: bad };

    const result = normSpace(inp.result);
    const startHm = normSpace(inp.startHm);
    const endHm = normSpace(inp.endHm);
    const handled = inp.handled.trim();

    // 기준값(C5) — 칸 단위. 보내기 ack 는 읽기만(표가 없거나 못 읽으면 처리 줄 기준만)
    const oldBase = isObj(wNow.cs_base) ? wNow.cs_base : {};
    const oldApp = baseAppOf(oldBase.app);
    const oldSheet = baseSheetOf(oldBase.sheet);
    const ackInfo = (await readItasPushAck(sb, [tid])).get(tid) ?? null;
    const effApp = baseFor({ csBase: { app: oldApp }, updatedAt: wNow.updated_at }, ackInfo ? { ack: ackInfo.ack, ackAt: ackInfo.ackAt } : null);
    const stored = storedCsHandlingOf(t.cs_handling);
    const ledger = t.sheet_key ? sheetHandlingOf(t.sheet_handling) : null;
    const side = csSideOf({ appKey: t.app_key, csSheetKey: t.cs_sheet_key, sheetKey: t.sheet_key, csHandling: stored, sheetHandling: ledger });

    // 처리자 저절로 채움(2026-12-11 사용자 Q2 "저장하는 사람으로 채움" · 검사실 X11) — 처리자 빈 채로 '완료'가 CS 로 가던 것
    const filledHandler = autoHandlerOf({
      input: inp,
      result,
      savedHandler: wNow.handler ?? '',
      baseHandler: effApp.handler,
      csHandler: side.handling?.handler ?? null,
      staffNames: names,
    });
    const handler = filledHandler || normSpace(inp.handler);
    const status = workStatusOf({ hold: inp.hold, result, startHm, endHm, handler });
    const ours5: PushValues = { handler, result, handled, start: startHm, end: endHm };
    const csBase: Record<string, unknown> = {};
    if (side.side === 'app') csBase.app = nextBaseOnSave(effApp, ours5, side.handling, { fields: PUSH_FIELDS, fromSheet: side.fromSheet });
    else if (oldApp) csBase.app = oldApp;
    if (ledger) csBase.sheet = nextBaseOnSave(oldSheet ?? {}, { handler, result, handled }, ledger, { fields: SHEET_BASE_FIELDS });
    else if (oldSheet) csBase.sheet = oldSheet;

    // 우리 값이 CS 쪽(M37)과 다르고 CS 는 기준 그대로 → "CS 에 안 보냄"(표시는 늘 계산값 — M38)
    const ours = { handler, result, handled, startHm, endHm };
    const sideBase = side.side === 'app' ? (csBase.app as Partial<CsHandling>) : (csBase.sheet as Partial<SheetHandling> | undefined);
    const unsent = side.side !== null && compareHandling(ours, side.handling, sideBase, side.side, { fromSheet: side.fromSheet }).state === 'ours';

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
    return { ok: true, work: workFromRow(rows[0]), filledHandler };
  } catch (err) {
    const f = failOf(err);
    return { ok: false, code: f.code, error: f.error };
  }
}

/**
 * 처리자 저절로 채움(2026-12-11 사용자 Q2 · 검사실 X11) — 아래가 **전부** 맞을 때만 저장하는 사람 이름, 아니면 ''.
 *  ① 처리여부가 끝난 값(workStatusOf 가 처리여부만으로 완료·이관 — 보류면 아님, 종료 시각만 있는 것도 아님)
 *  ② 이번에 보낸 처리자 칸이 빈칸 · 저장돼 있던 처리자도 빈칸(사람이 적었거나 일부러 지운 값은 절대 안 덮음)
 *  ③ CS 기준값(baseFor)의 처리자 빈칸 · CS 지금 사본의 처리자도 빈칸(CS 사람이 적은 처리자와 다른 이름을 만들지 않게 — X11 보다 한 겹 더)
 *  ④ 이름이 처리자 검사(checkWorkInput — 이름 목록·20자)를 그대로 통과(목록에 없는 이름이면 안 채움)
 */
function autoHandlerOf(x: {
  input: ItasWorkInput;
  result: string;
  savedHandler: string;
  baseHandler: string;
  csHandler: string | null;
  staffNames: readonly string[];
}): string {
  const done = workStatusOf({ hold: x.input.hold, result: x.result, startHm: '', endHm: '', handler: '' });
  if (done !== '완료' && done !== '이관') return '';
  if (normSpace(x.input.handler) !== '' || normSpace(x.savedHandler) !== '') return '';
  if (normSpace(x.baseHandler) !== '' || normSpace(x.csHandler) !== '') return '';
  const by = normSpace(x.input.by);
  if (!by || by.length > 20) return '';
  if (checkWorkInput({ ...x.input, handler: by }, x.staffNames, { handler: x.savedHandler }) !== null) return '';
  return by;
}
