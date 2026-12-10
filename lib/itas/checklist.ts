import 'server-only';
import { createAdminClient, isSupabaseConfigured, ITAS_CHECKLISTS_TABLE, ITAS_TICKETS_TABLE } from '@/lib/supabase/server';
import { CK_LIMITS, cleanHead, validateBody } from './checklistBody';
import { pickChecklists, type ChecklistPickRow } from './checklistPick';
import { CHECKLIST_TEMPLATES, findTemplate } from './checklists';
import type { ChecklistFull, ChecklistHead, ChecklistListRow, ChecklistSource, ChecklistState, PublicChecklist } from './checklists/types';

/*
 * ITAS ⑥-a 점검표 저장·읽기(server-only). 설계 docs/tasks/2026-12-10-itas-stage3.md §7·§8 블록 B1.
 * 쓰는 곳 = it_itas_checklists 한 표(접수 표·처리 표·CS·네이버·카톡 0). 만들 때 양식 body 를 통째 복사(스냅숏).
 * 상태 draft → confirmed → void(진짜 삭제 없음). 모든 쓰기는 updated_at 문자열 그대로 .eq 조건부(JS Date 로 바꾸면 µs 잘려 늘 충돌).
 * 표 없음 = 42P01/PGRST205 만 → no_table(화면이 "SQL B1 먼저" 띠). 로그·응답엔 code 만(details 에 행 값이 들어 있음).
 */

const NAME_MAX = 20;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LIST_MAX = 50;
const CK_VENDOR_MAX = CK_LIMITS.headVendor;

export type ChecklistFail = {
  ok: false;
  code: 'no_table' | 'db_error' | 'not_found' | 'conflict' | 'invalid' | 'bad_state' | 'need_name';
  error: string;
  /** conflict 일 때 지금 줄(화면이 새 updated_at 으로 다시 시도·안내) */
  current?: { state: ChecklistState; updatedAt: string };
};
export type ChecklistListResult = { ok: true; rows: ChecklistListRow[] } | ChecklistFail;
export type ChecklistOneResult = { ok: true; checklist: ChecklistFull } | ChecklistFail;
export type ChecklistPickResult = { ok: true; picks: ChecklistPickRow[]; ticket: { vendor: string } } | ChecklistFail;
/** 공개 읽기 — confirmed 가 아니거나 틀린 id 면 kind 'none'(같은 결과). 표 없음·읽기 실패는 'error' */
export type PublicChecklistResult = { kind: 'ok'; checklist: PublicChecklist } | { kind: 'none' } | { kind: 'error' };

const NO_TABLE: ChecklistFail = { ok: false, code: 'no_table', error: '점검표 표가 아직 없어요 — SQL B1 을 먼저 실행해 주세요' };

class CkDbError extends Error {
  constructor(readonly pgCode: string) {
    super('itas-checklist-db');
  }
}
type DbError = { code?: string | null } | null | undefined;
function check(error: DbError): void {
  if (error) throw new CkDbError(String(error.code ?? '?').slice(0, 12));
}
function failFrom(op: string, err: unknown): ChecklistFail {
  const code = err instanceof CkDbError ? err.pgCode : 'exception';
  if (code === '42P01' || code === 'PGRST205') return NO_TABLE;
  console.warn(`[itas-checklist] ${op} 실패(${code})`);
  return { ok: false, code: 'db_error', error: `점검표를 처리하지 못했어요(오류 ${code}) — 잠시 뒤 다시 해 보세요` };
}

function parseId(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  return UUID_RE.test(s) ? s : null;
}
function cleanName(v: unknown): string {
  return (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, NAME_MAX);
}
function cleanStamp(v: unknown): string {
  return typeof v === 'string' ? v.slice(0, 64) : '';
}

type Row = {
  id: string;
  ticket_id: string;
  source: string;
  template_key: string | null;
  template_rev: number | null;
  title: string | null;
  state: string;
  head: unknown;
  confirmed_at: string | null;
  confirmed_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  body?: unknown;
};
const LIST_COLS = 'id, ticket_id, source, template_key, template_rev, title, state, head, confirmed_at, confirmed_by, created_by, created_at, updated_at';
const FULL_COLS = `${LIST_COLS}, body`;

function toListRow(r: Row): ChecklistListRow {
  return {
    id: r.id,
    source: (['builtin', 'template', 'ai', 'blank'].includes(r.source) ? r.source : 'blank') as ChecklistSource,
    templateKey: r.template_key ?? '',
    templateRev: r.template_rev ?? 0,
    title: r.title ?? '',
    state: (['draft', 'confirmed', 'void'].includes(r.state) ? r.state : 'draft') as ChecklistState,
    head: cleanHead(r.head),
    confirmedAt: r.confirmed_at,
    confirmedBy: r.confirmed_by ?? '',
    createdBy: r.created_by ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
/** 저장된 body 를 다시 검사해 돌려줌(저장 때 검사했어도 DB 에서 온 값은 믿지 않음) — 틀리면 null */
function toFull(r: Row): ChecklistFull | null {
  const v = validateBody(r.body);
  return v.ok ? { ...toListRow(r), ticketId: r.ticket_id, body: v.body } : null;
}

/** 접수별 점검표 목록(최근 먼저, 최대 50) — 본문 body 는 안 읽음 */
export async function listChecklists(ticketId: string): Promise<ChecklistListResult> {
  if (!isSupabaseConfigured()) return NO_TABLE;
  const tid = parseId(ticketId);
  if (!tid) return { ok: false, code: 'not_found', error: '접수를 찾을 수 없어요' };
  try {
    const r = await createAdminClient().from(ITAS_CHECKLISTS_TABLE).select(LIST_COLS).eq('ticket_id', tid).order('created_at', { ascending: false }).limit(LIST_MAX);
    check(r.error);
    return { ok: true, rows: ((r.data ?? []) as Row[]).map(toListRow) };
  } catch (err) {
    return failFrom('list', err);
  }
}

/** 한 장 전체(ITAS 화면용 — draft·void 도 읽음) */
export async function getChecklist(id: string): Promise<ChecklistOneResult> {
  if (!isSupabaseConfigured()) return NO_TABLE;
  const cid = parseId(id);
  if (!cid) return { ok: false, code: 'not_found', error: '점검표를 찾을 수 없어요' };
  try {
    const r = await createAdminClient().from(ITAS_CHECKLISTS_TABLE).select(FULL_COLS).eq('id', cid).maybeSingle();
    check(r.error);
    if (!r.data) return { ok: false, code: 'not_found', error: '점검표를 찾을 수 없어요' };
    const full = toFull(r.data as Row);
    if (!full) return { ok: false, code: 'invalid', error: '저장된 점검표 모양이 올바르지 않아요' };
    return { ok: true, checklist: full };
  } catch (err) {
    return failFrom('get', err);
  }
}

export type CreateChecklistInput = { ticketId: string; templateKey: string; templateRev?: number; head?: Partial<ChecklistHead>; by?: string };

/** 만들기 → draft. 양식 body 를 통째 스냅숏으로 저장(양식을 나중에 고쳐도 이 점검표는 그대로) */
export async function createChecklist(input: CreateChecklistInput): Promise<ChecklistOneResult> {
  if (!isSupabaseConfigured()) return NO_TABLE;
  const tid = parseId(input?.ticketId);
  if (!tid) return { ok: false, code: 'not_found', error: '접수를 찾을 수 없어요' };
  const key = typeof input?.templateKey === 'string' ? input.templateKey : '';
  const rev = typeof input?.templateRev === 'number' && Number.isInteger(input.templateRev) ? input.templateRev : undefined;
  const tpl = findTemplate(key, rev);
  if (!tpl) return { ok: false, code: 'invalid', error: '고른 양식을 찾을 수 없어요' };
  const v = validateBody(tpl.body);
  if (!v.ok) return { ok: false, code: 'invalid', error: '양식 모양이 올바르지 않아요' };
  const by = cleanName(input?.by);
  const source: ChecklistSource = tpl.origin === 'db' ? 'template' : tpl.key === 'blank' ? 'blank' : 'builtin';
  try {
    const sb = createAdminClient();
    // B1 약속: 흡수되지 않은 접수(merged_into null)에, 처리 줄을 연 뒤(has_work — 상세 열기가 먼저 만듦)만 — 숨은 줄에 점검표가 남지 않게
    const own = await sb.from(ITAS_TICKETS_TABLE).select('id, merged_into, has_work').eq('id', tid).maybeSingle();
    check(own.error);
    const t = own.data as { id: string; merged_into: string | null; has_work: boolean | null } | null;
    if (!t) return { ok: false, code: 'not_found', error: '접수를 찾을 수 없어요' };
    if (t.merged_into) return { ok: false, code: 'not_found', error: '다른 접수와 합쳐진 접수예요 — 화면을 새로 고쳐 주세요' };
    if (t.has_work !== true) return { ok: false, code: 'invalid', error: '처리 기록이 아직 안 열렸어요 — 화면을 새로 고친 뒤 다시 만들어 주세요' };
    const ins = await sb
      .from(ITAS_CHECKLISTS_TABLE)
      .insert({
        ticket_id: tid,
        source,
        template_key: tpl.key,
        template_rev: tpl.rev,
        title: v.body.title.slice(0, 120),
        body: v.body,
        head: cleanHead(input?.head),
        state: 'draft',
        created_by: by,
        updated_by: by,
      })
      .select(FULL_COLS)
      .single();
    check(ins.error);
    const full = toFull(ins.data as Row);
    if (!full) return { ok: false, code: 'invalid', error: '저장된 점검표 모양이 올바르지 않아요' };
    return { ok: true, checklist: full };
  } catch (err) {
    return failFrom('create', err);
  }
}

type Patch = Record<string, unknown>;

/** 조건부 update 한 번 — 바꾼 줄이 없으면 not_found / conflict(지금 줄을 같이 돌려줌) / bad_state 로 구분 */
async function guardedUpdate(op: string, id: string, expectedUpdatedAt: string, allowedStates: ChecklistState[], patch: Patch): Promise<ChecklistOneResult> {
  try {
    const sb = createAdminClient();
    const upd = await sb
      .from(ITAS_CHECKLISTS_TABLE)
      .update(patch)
      .eq('id', id)
      .eq('updated_at', expectedUpdatedAt)
      .in('state', allowedStates)
      .select(FULL_COLS);
    check(upd.error);
    const rows = (upd.data ?? []) as Row[];
    if (rows.length === 1) {
      const full = toFull(rows[0]);
      if (!full) return { ok: false, code: 'invalid', error: '저장된 점검표 모양이 올바르지 않아요' };
      return { ok: true, checklist: full };
    }
    const cur = await sb.from(ITAS_CHECKLISTS_TABLE).select('id, state, updated_at').eq('id', id).maybeSingle();
    check(cur.error);
    if (!cur.data) return { ok: false, code: 'not_found', error: '점검표를 찾을 수 없어요' };
    const c = cur.data as { state: ChecklistState; updated_at: string };
    if (!allowedStates.includes(c.state)) return { ok: false, code: 'bad_state', error: '지금 상태에서는 할 수 없어요', current: { state: c.state, updatedAt: c.updated_at } };
    return { ok: false, code: 'conflict', error: '다른 곳에서 먼저 바뀌었어요 — 다시 불러와 주세요', current: { state: c.state, updatedAt: c.updated_at } };
  } catch (err) {
    return failFrom(op, err);
  }
}

export type ChecklistActInput = { id: string; expectedUpdatedAt: string; by: string };

/** 확정 — draft 만, 이름 필수. 확정한 것만 인쇄·공개 링크로 나감 */
export async function confirmChecklist(input: ChecklistActInput): Promise<ChecklistOneResult> {
  if (!isSupabaseConfigured()) return NO_TABLE;
  const id = parseId(input?.id);
  if (!id) return { ok: false, code: 'not_found', error: '점검표를 찾을 수 없어요' };
  const by = cleanName(input?.by);
  if (!by) return { ok: false, code: 'need_name', error: '확정하는 사람 이름을 적어 주세요' };
  const now = new Date().toISOString();
  return guardedUpdate('confirm', id, cleanStamp(input?.expectedUpdatedAt), ['draft'], { state: 'confirmed', confirmed_at: now, confirmed_by: by, updated_by: by });
}

/** 지우기 — void 표시(이유 없이 이름만, 진짜 삭제 없음). draft·confirmed 둘 다 */
export async function voidChecklist(input: ChecklistActInput): Promise<ChecklistOneResult> {
  if (!isSupabaseConfigured()) return NO_TABLE;
  const id = parseId(input?.id);
  if (!id) return { ok: false, code: 'not_found', error: '점검표를 찾을 수 없어요' };
  const by = cleanName(input?.by);
  if (!by) return { ok: false, code: 'need_name', error: '지우는 사람 이름을 적어 주세요' };
  const now = new Date().toISOString();
  return guardedUpdate('void', id, cleanStamp(input?.expectedUpdatedAt), ['draft', 'confirmed'], { state: 'void', void_at: now, void_by: by, updated_by: by });
}

/** 머리(업체명·점검일·담당자) 고치기 — 확정 뒤에도 가능(본문은 안 바뀜). void 는 불가 */
export async function updateChecklistHead(input: ChecklistActInput & { head: Partial<ChecklistHead> }): Promise<ChecklistOneResult> {
  if (!isSupabaseConfigured()) return NO_TABLE;
  const id = parseId(input?.id);
  if (!id) return { ok: false, code: 'not_found', error: '점검표를 찾을 수 없어요' };
  return guardedUpdate('head', id, cleanStamp(input?.expectedUpdatedAt), ['draft', 'confirmed'], { head: cleanHead(input?.head), updated_by: cleanName(input?.by) });
}

/**
 * 공개 링크 읽기 — id·title·body·head·state·confirmed_at 여섯 칸만 select(접수 표 join 0 — 연락처·주소·증상·자산이 구조적으로 못 나감).
 * confirmed 가 아니거나 틀린 id·없는 id 면 모두 같은 { kind: 'none' }.
 */
export async function readPublicChecklist(id: string): Promise<PublicChecklistResult> {
  if (!isSupabaseConfigured()) return { kind: 'error' };
  const cid = parseId(id);
  if (!cid) return { kind: 'none' };
  try {
    const r = await createAdminClient().from(ITAS_CHECKLISTS_TABLE).select('id, title, body, head, state, confirmed_at').eq('id', cid).maybeSingle();
    check(r.error);
    const d = r.data as { id: string; title: string | null; body: unknown; head: unknown; state: string; confirmed_at: string | null } | null;
    if (!d || d.state !== 'confirmed' || !d.confirmed_at) return { kind: 'none' };
    const v = validateBody(d.body);
    if (!v.ok) return { kind: 'none' };
    return { kind: 'ok', checklist: { id: d.id, title: d.title ?? v.body.title, body: v.body, head: cleanHead(d.head), confirmedAt: d.confirmed_at } };
  } catch (err) {
    const code = err instanceof CkDbError ? err.pgCode : 'exception';
    if (code !== '42P01' && code !== 'PGRST205') console.warn(`[itas-checklist] public 읽기 실패(${code})`);
    return { kind: 'error' };
  }
}

/** 접수 제목·증상(앞 1500자)으로 양식 추천 3 + 머리 업체명 기본값(접수 업체). 못 고르면 빈 양식 하나. 읽기만 */
export async function pickChecklistsForTicket(ticketId: string): Promise<ChecklistPickResult> {
  if (!isSupabaseConfigured()) return NO_TABLE;
  const tid = parseId(ticketId);
  if (!tid) return { ok: false, code: 'not_found', error: '접수를 찾을 수 없어요' };
  try {
    const r = await createAdminClient().from(ITAS_TICKETS_TABLE).select('title, symptom, vendor').eq('id', tid).maybeSingle();
    check(r.error);
    if (!r.data) return { ok: false, code: 'not_found', error: '접수를 찾을 수 없어요' };
    const t = r.data as { title: string | null; symptom: string | null; vendor: string | null };
    const text = `${t.title ?? ''} ${(t.symptom ?? '').slice(0, 1500)}`;
    return { ok: true, picks: pickChecklists(text, CHECKLIST_TEMPLATES), ticket: { vendor: (t.vendor ?? '').slice(0, CK_VENDOR_MAX) } };
  } catch (err) {
    return failFrom('pick', err);
  }
}
