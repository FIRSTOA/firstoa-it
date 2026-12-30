import 'server-only';

/**
 * AI 구독 결제 — 표 셋(it_ai_receipts · it_ai_import_batches · it_ai_fx)을 읽고 쓰는 **유일한 곳**.
 * 설계 docs/tasks/2026-12-15-ai-subscription-mail.md §5 · SQL supabase/ai_subscription_schema.sql 머리 주석 "앱이 지킬 약속"(순서표 48번).
 * - 로그인·같은 사이트 확인과 값 검사는 부르는 액션(app/ai-subscription/actions.ts)이. 여기 오는 값은 importParse 가 정리한 것.
 * - 오류는 던짐(aiStoreError — code 만). **Supabase 오류의 message·details 는 로그·응답에 쓰지 않음**(줄 값이 통째로 들어 있음).
 * - 표 없음 = 42P01/PGRST205 만(isAiMissingTable). 권한 오류 등은 그냥 오류.
 * - 영수증·묶음에는 delete 없음(빼기 = state 'void'). 지우기는 환율 한 달 줄뿐.
 * - dedup_key 는 처음 넣은 뒤 바꾸지 않음. 동시 수정 = DB 가 준 updated_at 글자 그대로 .eq(Date 로 바꾸지 않음).
 * - Supabase 는 한 번에 1000줄까지 → 목록은 readAll 로 끝까지, 건수는 count head.
 */
import { AI_FX_TABLE, AI_IMPORT_BATCHES_TABLE, AI_RECEIPTS_TABLE, createAdminClient } from '@/lib/supabase/server';
import type { AiInsertPlan, AiLookupPlan, AiUpdatePlan } from './dedup';
import type { AiReportReceipt } from './reportKakao';
import { AI_CHECK_REASONS } from './types';
import type {
  AiBatchCounts,
  AiBatchRow,
  AiCheckReason,
  AiConfidence,
  AiEditField,
  AiEditPatch,
  AiExistingLookup,
  AiExistingRow,
  AiFxRow,
  AiKind,
  AiMailbox,
  AiReceiptClean,
  AiReceiptRow,
  AiReceiptSource,
  AiReceiptState,
  AiSumRow,
} from './types';
import { storedKind } from './vendors';

// ───────── 오류 ─────────

type PgErr = { code?: string | null } | null | undefined;

/** 표가 아직 없음(순서표 48번 전) — 42P01·PGRST205 만 */
export function isAiMissingTable(err: unknown): boolean {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return code === '42P01' || code === 'PGRST205';
}

/** 표 오류 → code 만 담은 Error(로그에도 code 만) */
function aiStoreError(what: string, err: PgErr): Error & { code: string } {
  const code = String(err?.code || 'unknown').slice(0, 12);
  console.warn(`[ai-receipts] ${what} 실패 code=${code}`);
  return Object.assign(new Error(`${what}(${code})`), { code });
}

const cutBy = (s: string) => [...String(s ?? '')].slice(0, 50).join('');

// ───────── 끝까지 읽기 ─────────

const PAGE = 1000;
/** 열쇠 목록으로 읽을 때 한 번에 — 개수와 주소 길이 둘 다(한글이 든 열쇠 200개면 주소가 너무 길어 거절됨) */
const IN_MAX = 200;
const IN_URL_MAX = 6000;

type Res = PromiseLike<{ data: unknown; error: PgErr }>;

async function readAll(what: string, page: (from: number, to: number) => Res): Promise<Db[]> {
  const out: Db[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw aiStoreError(what, error);
    const rows = (data ?? []) as Db[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** `.filter(칸, 'in', …)` 에 넣을 글자 — 값마다 따옴표(영수증 번호에 쉼표·괄호·따옴표가 있어도 안 깨지게. supabase-js .in() 은 안쪽 따옴표를 안 지킴) */
const quoted = (v: string) => `"${v.replace(/[\\"]/g, (c) => `\\${c}`)}"`;

function inChunks(values: readonly string[]): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let len = 0;
  for (const v of values.map(quoted)) {
    const n = encodeURIComponent(v).length + 3;
    if (cur.length && (cur.length >= IN_MAX || len + n > IN_URL_MAX)) {
      out.push(`(${cur.join(',')})`);
      cur = [];
      len = 0;
    }
    cur.push(v);
    len += n;
  }
  if (cur.length) out.push(`(${cur.join(',')})`);
  return out;
}

// ───────── DB 줄 → 화면 값 ─────────

type Db = Record<string, unknown>;

const RECEIPT_COLS =
  'id,dedup_key,source,mailbox,mail_date,from_domain,subject,vendor_key,vendor_text,product,kind,kind_override,state,check_reasons,' +
  'receipt_no,paid_on,currency,subtotal,tax,total,amount_text,krw_actual,seats,card_last4,confidence,batch_id,' +
  'edited_by,edited_at,edited_fields,void_reason,note,created_by,created_at,updated_at';
const EXISTING_COLS =
  'id,dedup_key,source,state,vendor_key,vendor_text,product,receipt_no,paid_on,currency,subtotal,tax,total,seats,card_last4,edited_fields,edited_at,updated_at';
const BATCH_COLS = 'id,fingerprint,mailboxes,period_from,period_to,collected_at,aside_session,counts,uploaded_by,uploaded_at';
const FX_COLS = 'key,rate,set_by,updated_at';

/** 자동 받기가 더 읽는 두 칸(순서표 53번 — mail_time) */
const TIME_COLS = ',mail_date,mail_time';

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
const ymd = (v: unknown) => (typeof v === 'string' && v !== '' ? v.slice(0, 10) : null);
/** numeric 은 숫자로 오지만 글자로 와도 같게 */
const numOrNull = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function existingOf(r: Db): AiExistingRow {
  return {
    id: str(r.id),
    dedupKey: str(r.dedup_key),
    source: str(r.source) as AiReceiptSource,
    state: str(r.state) as AiReceiptState,
    vendorKey: str(r.vendor_key),
    vendorText: str(r.vendor_text),
    product: str(r.product),
    receiptNo: str(r.receipt_no),
    paidOn: ymd(r.paid_on) ?? '',
    currency: str(r.currency),
    subtotal: numOrNull(r.subtotal),
    tax: numOrNull(r.tax),
    total: numOrNull(r.total) ?? 0,
    seats: numOrNull(r.seats),
    cardLast4: str(r.card_last4),
    editedFields: list(r.edited_fields) as AiEditField[],
    editedAt: strOrNull(r.edited_at),
    updatedAt: str(r.updated_at), // DB 글자 그대로
  };
}

const KNOWN_REASONS: ReadonlySet<string> = new Set(AI_CHECK_REASONS);

function receiptOf(r: Db): AiReceiptRow {
  return {
    ...existingOf(r),
    mailbox: str(r.mailbox) as AiMailbox | '',
    mailDate: ymd(r.mail_date),
    fromDomain: str(r.from_domain),
    subject: str(r.subject),
    kind: storedKind(str(r.vendor_key), str(r.product), str(r.kind) as AiKind),
    kindOverride: strOrNull(r.kind_override) as AiKind | null,
    checkReasons: list(r.check_reasons).filter((c): c is AiCheckReason => KNOWN_REASONS.has(c)),
    amountText: str(r.amount_text),
    krwActual: numOrNull(r.krw_actual),
    confidence: str(r.confidence) as AiConfidence,
    batchId: strOrNull(r.batch_id),
    editedBy: str(r.edited_by),
    voidReason: str(r.void_reason),
    note: str(r.note),
    createdBy: str(r.created_by),
    createdAt: str(r.created_at),
  };
}

function batchOf(r: Db): AiBatchRow {
  const c = (typeof r.counts === 'object' && r.counts !== null ? r.counts : {}) as Record<string, unknown>;
  const n = (k: string) => numOrNull(c[k]) ?? 0;
  return {
    id: str(r.id),
    fingerprint: str(r.fingerprint),
    mailboxes: list(r.mailboxes) as AiMailbox[],
    periodFrom: ymd(r.period_from),
    periodTo: ymd(r.period_to),
    collectedAt: strOrNull(r.collected_at),
    asideSession: str(r.aside_session),
    counts: {
      new: n('new'), same: n('same'), changed: n('changed'), check: n('check'), unreadable: n('unreadable'), skipped: n('skipped'),
      inserted: n('inserted'), updated: n('updated'),
      // 0 이라고 적혀 있을 때만 "끝까지 했음"(모르면 안 모은 쪽으로 — 알림이 조용히 꺼지지 않게)
      incomplete: c.incomplete === 0 ? 0 : 1,
    },
    uploadedBy: str(r.uploaded_by),
    uploadedAt: str(r.uploaded_at),
  };
}

// ───────── 화면 값 → DB 칸 ─────────

/** 정리된 영수증 → DB 칸(dedup_key·source·state·이유·사람 칸은 부르는 쪽) */
function receiptCols(r: AiReceiptClean): Db {
  return {
    mailbox: r.mailbox,
    mail_date: r.mailDate,
    from_domain: r.fromDomain,
    subject: r.subject,
    vendor_key: r.vendorKey,
    vendor_text: r.vendorText,
    product: r.product,
    kind: r.kind,
    receipt_no: r.receiptNo,
    paid_on: r.paidOn,
    currency: r.currency,
    subtotal: r.subtotal,
    tax: r.tax,
    total: r.total,
    amount_text: r.amountText,
    seats: r.seats,
    card_last4: r.cardLast4,
    confidence: r.confidence,
    note: r.note,
  };
}

/** 고칠 수 있는 칸 → DB 칸 이름(AiEditField 전부 + 다시 계산한 kind) */
const EDIT_COL: Record<AiEditField | 'kind', string> = {
  vendorKey: 'vendor_key',
  kindOverride: 'kind_override',
  kind: 'kind',
  product: 'product',
  paidOn: 'paid_on',
  currency: 'currency',
  subtotal: 'subtotal',
  tax: 'tax',
  total: 'total',
  seats: 'seats',
  cardLast4: 'card_last4',
  krwActual: 'krw_actual',
  note: 'note',
};

function patchCols(p: AiEditPatch & { kind?: AiKind }): Db {
  const out: Db = {};
  for (const [k, v] of Object.entries(p)) if (v !== undefined && k in EDIT_COL) out[EDIT_COL[k as keyof typeof EDIT_COL]] = v;
  return out;
}

// ───────── 영수증 읽기 ─────────

/** 결제일 기간 안 줄 전부(뺀 줄 포함) — 최근 것부터, 1000줄 넘어도 끝까지 */
export async function listReceiptRows(from: string | null, to: string | null): Promise<AiReceiptRow[]> {
  const sb = createAdminClient();
  const rows = await readAll('영수증 목록 읽기', (a, b) => {
    let q = sb.from(AI_RECEIPTS_TABLE).select(RECEIPT_COLS);
    if (from) q = q.gte('paid_on', from);
    if (to) q = q.lte('paid_on', to);
    return q.order('paid_on', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false }).range(a, b);
  });
  // 읽는 사이 줄이 늘어 페이지가 밀리면 같은 줄이 두 번 올 수 있음
  return [...new Map(rows.map((r) => [str(r.id), receiptOf(r)])).values()];
}

export async function readReceipt(id: string): Promise<AiReceiptRow | null> {
  const { data, error } = await createAdminClient().from(AI_RECEIPTS_TABLE).select(RECEIPT_COLS).eq('id', id).maybeSingle();
  if (error) throw aiStoreError('영수증 읽기', error);
  return data ? receiptOf(data as unknown as Db) : null;
}

/**
 * 판정에 쓸 이미 있는 줄 — 세 갈래를 **다** 읽음(types.ts AiExistingLookup 주석). 하나라도 실패하면 던짐(빈 목록으로 넘기지 않음 —
 * 그러면 이미 있는 영수증이 '새로'로 보여 같은 돈이 두 번 세짐). times(자동 받기만) = 메일 받은 날·시각도 같이.
 */
export async function lookupExisting(plan: AiLookupPlan, opts: { times?: boolean } = {}): Promise<AiExistingLookup> {
  const sb = createAdminClient();
  const cols = opts.times ? EXISTING_COLS + TIME_COLS : EXISTING_COLS;
  const existing = opts.times ? (r: Db): AiExistingRow => ({ ...existingOf(r), mailDate: ymd(r.mail_date), mailTime: strOrNull(r.mail_time) }) : existingOf;
  const byIn = async (what: string, col: 'dedup_key' | 'receipt_no', values: readonly string[]) => {
    const out: AiExistingRow[] = [];
    for (const set of inChunks(values)) {
      const rows = await readAll(what, (a, b) => sb.from(AI_RECEIPTS_TABLE).select(cols).filter(col, 'in', set).order('id').range(a, b));
      out.push(...rows.map(existing));
    }
    return out;
  };
  const byDay = async () => {
    if (!plan.paidFrom || !plan.paidTo) return [];
    const [from, to] = [plan.paidFrom, plan.paidTo];
    const rows = await readAll('같은 기간 영수증 읽기', (a, b) =>
      sb.from(AI_RECEIPTS_TABLE).select(cols).gte('paid_on', from).lte('paid_on', to).order('paid_on').order('id').range(a, b),
    );
    return rows.map(existing);
  };
  const [byKey, byReceiptNo, byPaidOn] = await Promise.all([
    byIn('중복 열쇠로 읽기', 'dedup_key', plan.keys),
    byIn('영수증 번호로 읽기', 'receipt_no', plan.receiptNos),
    byDay(),
  ]);
  return { byKey, byReceiptNo, byPaidOn };
}

/** 열쇠가 이 글자로 시작하는 줄의 열쇠들(직접 넣기 — 번호 없는 영수증의 #1·#2…). `%`·`_`·`\` 는 글자 그대로 */
export async function readKeysStartingWith(prefix: string): Promise<string[]> {
  const pattern = `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const sb = createAdminClient();
  const rows = await readAll('같은 날 영수증 열쇠 읽기', (a, b) => sb.from(AI_RECEIPTS_TABLE).select('id,dedup_key').like('dedup_key', pattern).order('id').range(a, b));
  return rows.map((r) => str(r.dedup_key));
}

// ───────── 영수증 쓰기 ─────────

/** mail_time 칸이 아직 없음(순서표 53번 전) — 칸 이름까지 볼 것(다른 칸 문제를 이것으로 보지 않게). message 는 여기서만 보고 밖으로 안 냄 */
function isMissingMailTime(err: (PgErr & { message?: string | null }) | null | undefined): boolean {
  return (err?.code === '42703' || err?.code === 'PGRST204') && /\bmail_time\b/.test(String(err?.message ?? ''));
}

/**
 * 새 영수증 넣기 — 요청 하나(= 전부 들어가거나 전부 안 들어감). 그 사이 누가 먼저 넣은 열쇠는 조용히 건너뜀.
 * 반환 = 실제로 들어간 수(DB 가 돌려준 id 수). 받은 시각은 있을 때만 보내고, 칸이 없으면 그 칸만 빼고 한 번 더(앞 요청은 하나도 안 들어간 것).
 */
export async function insertReceipts(plans: readonly AiInsertPlan[], batchId: string, by: string): Promise<number> {
  if (plans.length === 0) return 0;
  const rows = plans.map((p) => ({
    dedup_key: p.dedupKey,
    source: 'aside',
    state: p.state,
    check_reasons: p.checkReasons,
    batch_id: batchId,
    created_by: cutBy(by),
    ...receiptCols(p.receipt),
  }));
  const send = (list: Db[]) => createAdminClient().from(AI_RECEIPTS_TABLE).upsert(list, { onConflict: 'dedup_key', ignoreDuplicates: true }).select('id');
  const timed = plans.some((p) => p.mailTime);
  let { data, error } = await send(timed ? rows.map((r, i) => ({ ...r, mail_time: plans[i].mailTime ?? null })) : rows);
  if (timed && isMissingMailTime(error)) ({ data, error } = await send(rows));
  if (error) throw aiStoreError('영수증 넣기', error);
  return (data ?? []).length;
}

/** '바뀜' 줄 하나 고치기 — 읽었을 때 그대로일 때만. false = 그 사이 누가 고침(안 건드림) */
export async function applyUpdatePlan(u: AiUpdatePlan): Promise<boolean> {
  const cols = patchCols(u.fields);
  if (u.review) Object.assign(cols, { state: u.review.state, check_reasons: u.review.checkReasons });
  const { data, error } = await createAdminClient()
    .from(AI_RECEIPTS_TABLE)
    .update(cols)
    .eq('id', u.id)
    .eq('updated_at', u.expectedUpdatedAt)
    .select('id');
  if (error) throw aiStoreError('바뀐 영수증 고치기', error);
  return (data ?? []).length > 0;
}

export type AiRowWrite = { kind: 'ok'; row: AiReceiptRow } | { kind: 'conflict' } | { kind: 'not_found' };

async function writeRow(what: string, id: string, expectedUpdatedAt: string, cols: Db): Promise<AiRowWrite> {
  const { data, error } = await createAdminClient()
    .from(AI_RECEIPTS_TABLE)
    .update(cols)
    .eq('id', id)
    .eq('updated_at', expectedUpdatedAt)
    .select(RECEIPT_COLS);
  if (error) throw aiStoreError(what, error);
  const hit = ((data ?? []) as unknown as Db[])[0];
  if (hit) return { kind: 'ok', row: receiptOf(hit) };
  return (await readReceipt(id)) ? { kind: 'conflict' } : { kind: 'not_found' };
}

/** 사람이 고침·확인함 — 상태 ok, 확인 필요 이유는 비움(뺐다 되살려도 다시 '확인 필요'가 되지 않게) */
export function saveEdit(input: {
  id: string;
  expectedUpdatedAt: string;
  patch: AiEditPatch & { kind?: AiKind };
  editedFields: AiEditField[];
  by: string;
}): Promise<AiRowWrite> {
  return writeRow('영수증 고치기', input.id, input.expectedUpdatedAt, {
    ...patchCols(input.patch),
    state: 'ok',
    check_reasons: [],
    edited_fields: input.editedFields,
    edited_by: cutBy(input.by),
    edited_at: new Date().toISOString(),
  });
}

/** 숫자에서 빼기 / 되살리기 — 누가 언제 했는지는 edited_by·edited_at 에 */
export function saveState(input: {
  id: string;
  expectedUpdatedAt: string;
  state: AiReceiptState;
  voidReason: string;
  by: string;
}): Promise<AiRowWrite> {
  return writeRow(input.state === 'void' ? '숫자에서 빼기' : '되살리기', input.id, input.expectedUpdatedAt, {
    state: input.state,
    void_reason: input.voidReason,
    edited_by: cutBy(input.by),
    edited_at: new Date().toISOString(),
  });
}

/**
 * 사람이 직접 넣기(source 'manual', 바로 확인된 줄). 같은 열쇠가 이미 있으면(23505) duplicate.
 * auto = 자동 받기가 남겨 둔 줄의 [넣기] — 값은 어사이드가 모은 것이라 source 'aside'(다음 실행이 값이 바뀐 것을 알아봄), 만든 이 createdBy, 확인한 이 by.
 */
export async function insertManual(input: {
  dedupKey: string;
  receipt: AiReceiptClean;
  kindOverride: AiKind | null;
  krwActual: number | null;
  by: string;
  auto?: { createdBy: string; mailTime: string | null };
}): Promise<{ kind: 'ok'; row: AiReceiptRow } | { kind: 'duplicate' }> {
  const { data, error } = await createAdminClient()
    .from(AI_RECEIPTS_TABLE)
    .insert({
      dedup_key: input.dedupKey,
      source: input.auto ? 'aside' : 'manual',
      state: 'ok',
      check_reasons: [],
      ...receiptCols(input.receipt),
      ...(input.auto?.mailTime ? { mail_time: input.auto.mailTime } : {}),
      kind_override: input.kindOverride,
      krw_actual: input.krwActual,
      created_by: cutBy(input.auto?.createdBy ?? input.by),
      edited_by: cutBy(input.by),
      edited_at: new Date().toISOString(),
    })
    .select(RECEIPT_COLS)
    .single();
  if (error) {
    if (error.code === '23505') return { kind: 'duplicate' };
    throw aiStoreError('영수증 직접 넣기', error);
  }
  return { kind: 'ok', row: receiptOf(data as unknown as Db) };
}

// ───────── 묶음 ─────────

/**
 * 묶음 한 줄을 먼저 넣고 그 id 를 돌려줌(영수증이 이 id 를 가리킴). counts 는 incomplete 1 로 넣을 것 —
 * 영수증을 넣다 멈추면 이 줄이 "끝까지 못 한 것"으로 남아 "지난달 안 모음" 알림이 꺼지지 않음. 다 되면 finishBatch.
 */
export async function insertBatch(input: {
  fingerprint: string;
  mailboxes: AiMailbox[];
  periodFrom: string | null;
  periodTo: string | null;
  collectedAt: string | null;
  asideSession: string;
  counts: AiBatchCounts;
  by: string;
}): Promise<string> {
  const { data, error } = await createAdminClient()
    .from(AI_IMPORT_BATCHES_TABLE)
    .insert({
      fingerprint: input.fingerprint,
      mailboxes: input.mailboxes,
      period_from: input.periodFrom,
      period_to: input.periodTo,
      collected_at: input.collectedAt,
      aside_session: input.asideSession,
      counts: input.counts,
      uploaded_by: cutBy(input.by),
    })
    .select('id')
    .single();
  if (error) throw aiStoreError('묶음 기록 넣기', error);
  return str((data as unknown as Db).id);
}

/** 저장이 끝난 뒤 진짜 숫자로(0줄이면 오류 — 조용히 넘기지 않음) */
export async function finishBatch(id: string, counts: AiBatchCounts): Promise<void> {
  const { data, error } = await createAdminClient().from(AI_IMPORT_BATCHES_TABLE).update({ counts }).eq('id', id).select('id');
  if (error) throw aiStoreError('묶음 기록 마무리', error);
  if ((data ?? []).length === 0) throw aiStoreError('묶음 기록 마무리', { code: 'no_row' });
}

/** 올린 묶음 — 최근 것부터. since(ISO) 를 주면 그 뒤에 올린 것만 */
export async function listBatchRows(opts: { limit: number; since?: string }): Promise<AiBatchRow[]> {
  let q = createAdminClient().from(AI_IMPORT_BATCHES_TABLE).select(BATCH_COLS);
  if (opts.since) q = q.gte('uploaded_at', opts.since);
  const { data, error } = await q.order('uploaded_at', { ascending: false }).limit(opts.limit);
  if (error) throw aiStoreError('묶음 목록 읽기', error);
  return ((data ?? []) as unknown as Db[]).map(batchOf);
}

/** 같은 지문의 묶음 중 가장 최근(없으면 null) — "이미 올린 묶음이에요" 안내용 */
export async function readLatestBatchByFingerprint(fingerprint: string): Promise<{ at: string; by: string } | null> {
  const { data, error } = await createAdminClient()
    .from(AI_IMPORT_BATCHES_TABLE)
    .select('uploaded_at,uploaded_by')
    .eq('fingerprint', fingerprint)
    .order('uploaded_at', { ascending: false })
    .limit(1);
  if (error) throw aiStoreError('같은 묶음 찾기', error);
  const hit = ((data ?? []) as unknown as Db[])[0];
  return hit ? { at: str(hit.uploaded_at), by: str(hit.uploaded_by) } : null;
}

// ───────── 환율 ─────────

export async function readFxRows(): Promise<AiFxRow[]> {
  const { data, error } = await createAdminClient().from(AI_FX_TABLE).select(FX_COLS).order('key', { ascending: false }).limit(PAGE);
  if (error) throw aiStoreError('환율 읽기', error);
  return ((data ?? []) as unknown as Db[]).map((r) => ({ key: str(r.key), rate: numOrNull(r.rate) ?? 0, setBy: str(r.set_by), updatedAt: str(r.updated_at) }));
}

/** 환율 넣기(있으면 고침) / rate null = 그 달 줄 지우기 — 열쇠·범위 검사와 'base' 지우기 거절은 부르는 액션이 */
export async function saveFx(key: string, rate: number | null, by: string): Promise<void> {
  const sb = createAdminClient();
  const { error } =
    rate === null
      ? await sb.from(AI_FX_TABLE).delete().eq('key', key)
      : await sb.from(AI_FX_TABLE).upsert({ key, rate, set_by: cutBy(by) }, { onConflict: 'key' });
  if (error) throw aiStoreError(rate === null ? '환율 지우기' : '환율 넣기', error);
}

// ───────── 홈 카드(필요한 칸만) ─────────

/** 확인 필요 줄 수(기간과 상관없음 — count head) */
export async function countCheckReceipts(): Promise<number> {
  const { count, error } = await createAdminClient().from(AI_RECEIPTS_TABLE).select('id', { count: 'exact', head: true }).eq('state', 'check');
  if (error) throw aiStoreError('확인 필요 세기', error);
  return count ?? 0;
}

// ───────── 자동 받기(판정·기간 계산에 필요한 칸만) ─────────

/** 최고 금액·처음 보는 서비스·지난달 합계·다달이 오던 결제를 볼 때 쓰는 얇은 줄 */
export type AiHistoryRow = {
  id: string;
  source: AiReceiptSource;
  vendorKey: string;
  kind: AiKind;
  kindOverride: AiKind | null;
  state: AiReceiptState;
  product: string;
  fromDomain: string;
  paidOn: string;
  currency: string;
  total: number;
  krwActual: number | null;
};

/** 결제일이 from 이후인 줄 전부(뺀 줄 포함) — 영수증 번호·제목·카드는 안 읽음 */
export async function readHistoryRows(from: string): Promise<AiHistoryRow[]> {
  const sb = createAdminClient();
  const rows = await readAll('지난 영수증 읽기', (a, b) =>
    sb.from(AI_RECEIPTS_TABLE)
      .select('id,source,vendor_key,kind,kind_override,state,product,from_domain,paid_on,currency,total,krw_actual')
      .gte('paid_on', from).order('id').range(a, b),
  );
  return rows.map((r) => ({
    id: str(r.id),
    source: str(r.source) as AiReceiptSource,
    vendorKey: str(r.vendor_key),
    kind: storedKind(str(r.vendor_key), str(r.product), str(r.kind) as AiKind),
    kindOverride: strOrNull(r.kind_override) as AiKind | null,
    state: str(r.state) as AiReceiptState,
    product: str(r.product),
    fromDomain: str(r.from_domain),
    paidOn: ymd(r.paid_on) ?? '',
    currency: str(r.currency),
    total: numOrNull(r.total) ?? 0,
    krwActual: numOrNull(r.krw_actual),
  }));
}

/** id 로 몇 줄(남겨 둠 '바뀜' 줄의 지금 값) — 판정용 칸 그대로 */
export async function readExistingByIds(ids: readonly string[]): Promise<AiExistingRow[]> {
  if (ids.length === 0) return [];
  const { data, error } = await createAdminClient().from(AI_RECEIPTS_TABLE).select(EXISTING_COLS).filter('id', 'in', `(${ids.join(',')})`).limit(PAGE);
  if (error) throw aiStoreError('영수증 몇 줄 읽기', error);
  return ((data ?? []) as unknown as Db[]).map(existingOf);
}

/** 합계에 필요한 네 칸만(뺀 줄 빼고) — 나머지 칸은 빈 값이라 sumRows 말고 다른 데 쓰지 말 것 */
export async function readSumRows(from: string, to: string): Promise<AiSumRow[]> {
  const sb = createAdminClient();
  const rows = await readAll('이번 달 영수증 읽기', (a, b) =>
    sb.from(AI_RECEIPTS_TABLE).select('id,state,paid_on,currency,total,krw_actual').gte('paid_on', from).lte('paid_on', to).neq('state', 'void').order('id').range(a, b),
  );
  return rows.map((r) => ({
    vendorKey: '',
    vendorText: '',
    kind: 'sub',
    kindOverride: null,
    state: str(r.state) as AiReceiptState,
    paidOn: ymd(r.paid_on) ?? '',
    currency: str(r.currency),
    total: numOrNull(r.total) ?? 0,
    krwActual: numOrNull(r.krw_actual),
    seats: null,
    cardLast4: '',
  }));
}

// ───────── 새 결제 카톡 보고(필요한 칸만) ─────────

/**
 * 들어온 때(created_at)가 [sinceAt, untilAt] 인 영수증(뺀 줄 빼고) — 새 결제 카톡 보고(설계 docs/tasks/2026-12-30-ai-new-payment-kakao.md N2·R9).
 * **경계를 포함해 넉넉히 읽고**, (since, until] 판정은 reportKakao.inReportWindow 한 곳이 함(R6). 1000줄 넘어도 끝까지.
 * 메일 주소·제목·보낸 곳·카드·영수증 번호·메모·어사이드 원문(vendor_text)은 **안 읽음**(R18). product 는 종류 바로잡기(storedKind)에만 쓰고 안 돌려줌.
 */
export async function readReportRows(sinceAt: string, untilAt: string): Promise<AiReportReceipt[]> {
  const sb = createAdminClient();
  const rows = await readAll('새로 들어온 영수증 읽기', (a, b) =>
    sb.from(AI_RECEIPTS_TABLE)
      .select('id,created_at,state,vendor_key,kind,kind_override,product,paid_on,currency,total,krw_actual')
      .gte('created_at', sinceAt).lte('created_at', untilAt).neq('state', 'void')
      .order('created_at').order('id').range(a, b),
  );
  return rows.map((r) => ({
    id: str(r.id),
    createdAt: str(r.created_at), // DB 글자 그대로(µs 포함 — 구간 판정용)
    state: str(r.state) as AiReceiptState,
    vendorKey: str(r.vendor_key),
    kind: storedKind(str(r.vendor_key), str(r.product), str(r.kind) as AiKind),
    kindOverride: strOrNull(r.kind_override) as AiKind | null,
    paidOn: ymd(r.paid_on) ?? '',
    currency: str(r.currency),
    total: numOrNull(r.total) ?? 0,
    krwActual: numOrNull(r.krw_actual),
  }));
}
