'use server';

/**
 * AI 구독 결제 화면 액션 — async 함수만 export('use server'). 설계 docs/tasks/2026-12-15-ai-subscription-mail.md §4 · §5 · AM4·AM10·AM13.
 * 입출력 모양은 lib/aiSubscription/types.ts "서버 액션 입출력" 절 그대로, DB 는 lib/aiSubscription/store.ts 만.
 * - 전부 첫 줄 requireUser() — **시험 모드에선 로그인 없이도 됨**(2026-12-16 사용자 결정: 로그인 작업을 미루는 동안). 로그인을 'on' 으로 켜면
 *   requireUser 가 throw 하므로 저절로 로그인한 사람만(그 throw 는 잡지 않음). 이름 = 로그인 이름, 없으면 화면에 적은 이름(by — 확인 안 된 글자), 그것도 없으면 ''.
 * - 같은 사이트 요청만(isSameSiteRequest), 화면 값을 믿지 않음 — 저장은 같은 글을 처음부터 다시 읽고 DB 도 다시 읽어 지문이 같을 때만.
 * - revalidatePath 없음. 로그는 `[ai-receipts]` code·건수·ms 만(제목·금액·이름·Supabase 오류 글 금지).
 * - 이 앱 DB 세 표만 씀 — 시트·네이버·카톡·메일 호출 0.
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부('on' 이면 저절로).
 */
import { createHash } from 'node:crypto';
import { headers } from 'next/headers';
import {
  assignDedupKeys,
  batchCounts,
  canonicalBatchText,
  countVerdicts,
  dedupBase,
  judgeRows,
  lookupPlan,
  manualDedupKey,
  planSave,
  similarExisting,
} from '@/lib/aiSubscription/dedup';
import {
  cleanEditPatch,
  cleanManualReceipt,
  cleanText,
  cutText,
  isIncompleteRun,
  maskSensitive,
  parseAiImport,
  readYmd,
  type AiFieldError,
} from '@/lib/aiSubscription/importParse';
import { loadDailyUsdKrw } from '@/lib/aiSubscription/fxDaily';
import { fxFromRows, isFxKey, isValidRate } from '@/lib/aiSubscription/money';
import {
  applyUpdatePlan,
  finishBatch,
  insertBatch,
  insertManual,
  insertReceipts,
  isAiMissingTable,
  listBatchRows,
  listReceiptRows,
  lookupExisting,
  readFxRows,
  readKeysStartingWith,
  readLatestBatchByFingerprint,
  readReceipt,
  saveEdit,
  saveFx,
  saveState,
  type AiRowWrite,
} from '@/lib/aiSubscription/store';
import { AI_BY_MAX, AI_FIELD_LABEL, AI_FX_MAX, AI_FX_MIN, AI_PASTE_MAX_ROWS, AI_TEXT_MAX } from '@/lib/aiSubscription/types';
import type {
  AiActionFail,
  AiAddInput,
  AiBatchListResult,
  AiEditField,
  AiEditPatch,
  AiKind,
  AiListInput,
  AiListResult,
  AiMailbox,
  AiParsedBatch,
  AiPreviewResult,
  AiPreviewRow,
  AiRestoreInput,
  AiRowResult,
  AiSaveInput,
  AiSavePick,
  AiSaveResult,
  AiSetFxInput,
  AiSetFxResult,
  AiUpdateInput,
  AiVoidInput,
} from '@/lib/aiSubscription/types';
import { kindOf } from '@/lib/aiSubscription/vendors';
import { requireUser, type SessionUser } from '@/lib/auth/session';
import { kstTodayYmd } from '@/lib/contracts/renewal';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';

type Fail = AiActionFail;

const TEXT: Record<string, string> = {
  denied: '이 앱 화면에서만 할 수 있어요.',
  no_table: 'AI 구독 결제 표가 아직 없어요 — 순서표 48번 SQL 먼저 실행해 주세요.',
  invalid: '입력 모양이 이상해요 — 화면을 새로 고친 뒤 다시 해 주세요.',
  stale: '미리보기 뒤에 글이 바뀌었거나 날짜가 넘어갔어요 — [미리보기]를 다시 해 주세요.',
  not_found: '없는 영수증이에요 — 화면을 다시 읽어 주세요.',
  conflict: '다른 사람이 먼저 고쳤어요 — 화면을 다시 읽은 뒤 해 주세요.',
  same_day: '같은 날 같은 금액의 영수증이 이미 있어요 — 같은 결제가 아니라 따로 낸 돈이 맞는지 확인해 주세요.',
  duplicate: '같은 영수증이 이미 있어요 — 영수증 목록에서 찾아 주세요.',
  interrupted:
    '저장하다가 멈췄어요 — 같은 글로 [미리보기]를 다시 해 주세요. 이미 들어간 영수증은 "같음"으로 나오고 두 번 들어가지 않아요. 남은 것만 다시 저장하면 돼요.',
  batch_unfinished:
    '영수증은 저장했는데 "모았음" 표시를 남기지 못했어요 — 같은 글로 [미리보기] → [저장]을 한 번 더 해 주세요(같은 영수증은 두 번 들어가지 않아요).',
  error: '처리하지 못했어요 — 잠시 뒤 화면을 다시 읽어 확인한 뒤 해 주세요.',
};

function fail(code: string, error?: string): Fail {
  return { ok: false, code, error: error ?? TEXT[code] ?? TEXT.error };
}

const codeOf = (err: unknown) => String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12);

/** DB·코드 오류 → 쉬운 말. code 만 로그(오류 글에는 줄 값이 들어 있을 수 있음) */
function failFrom(err: unknown, what: string, code = 'error'): Fail {
  console.warn(`[ai-receipts] ${what} code=${codeOf(err)}`);
  return fail(isAiMissingTable(err) ? 'no_table' : code);
}

/** 화면에 적은 이름 → 20자. 메일 주소·전화 꼴이면 안 남김 */
function typedName(v: unknown): string {
  const s = cleanText(v);
  return maskSensitive(s).masked ? '' : cutText(s, AI_BY_MAX);
}

/** 같은 사이트 + Supabase 설정 — 통과하면 이름(로그인 이름 먼저, 없으면 화면에 적은 이름), 아니면 실패 값 */
async function gate(u: SessionUser | null, typed?: unknown): Promise<{ ok: true; by: string } | Fail> {
  if (!isSameSiteRequest(await headers())) return fail('denied');
  if (!isSupabaseConfigured()) return fail('error', 'Supabase 설정이 없어요.');
  return { ok: true, by: [...String(u?.name ?? '')].slice(0, 50).join('') || typedName(typed) };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** updated_at 글자 — 그대로 돌려받은 것만(바꾸지 않음) */
const stamp = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : null);

// ───────── 미리보기·저장(같은 길) ─────────

const fingerprintOf = (b: AiParsedBatch) => createHash('sha256').update(canonicalBatchText(b), 'utf8').digest('hex');

/** 글을 읽은 것 → 판정한 줄들(이미 있는 줄은 세 갈래를 다 읽음 — 하나라도 실패하면 throw) */
async function judge(parsed: AiParsedBatch): Promise<AiPreviewRow[]> {
  const keyed = assignDedupKeys(parsed.rows);
  return judgeRows(keyed, await lookupExisting(lookupPlan(keyed)));
}

/** 1) 미리보기 — 아무것도 안 씀 */
export async function previewAiReceipts(text: string): Promise<AiPreviewResult> {
  const u = await requireUser();
  const g = await gate(u);
  if (!g.ok) return g;
  const t0 = Date.now();
  try {
    const parsed = parseAiImport(text, kstTodayYmd());
    if (!parsed.ok) return fail(parsed.code, parsed.error);
    const fingerprint = fingerprintOf(parsed);
    const [rows, alreadyUploaded] = await Promise.all([judge(parsed), readLatestBatchByFingerprint(fingerprint)]);
    const counts = countVerdicts(rows, parsed.skipped);
    console.info(`[ai-receipts] 미리보기 code=ok 줄=${rows.length} 새로=${counts.new} 확인=${counts.check} ms=${Date.now() - t0}`);
    return {
      ok: true,
      preview: {
        fingerprint,
        format: parsed.format,
        envelope: parsed.envelope,
        collectedAt: parsed.collectedAt,
        period: parsed.period,
        mailboxes: parsed.mailboxes,
        counts,
        rows,
        skipped: parsed.skipped,
        warnings: parsed.warnings,
        alreadyUploaded,
      },
    };
  } catch (err) {
    return failFrom(err, '미리보기 실패');
  }
}

function readPicks(v: unknown): AiSavePick[] | null {
  if (!Array.isArray(v) || v.length > AI_PASTE_MAX_ROWS) return null;
  const out: AiSavePick[] = [];
  for (const p of v) {
    if (!isObject(p) || typeof p.key !== 'string' || p.key.length === 0 || p.key.length > 400) return null;
    const expected = p.expectedUpdatedAt === null || p.expectedUpdatedAt === undefined ? null : stamp(p.expectedUpdatedAt);
    if (expected === null && typeof p.expectedUpdatedAt === 'string') return null;
    out.push({ key: p.key, expectedUpdatedAt: expected });
  }
  return out;
}

/**
 * 2) 저장 — 묶음 줄을 **먼저** 넣되 "끝까지 못 함"(incomplete 1)으로, 영수증을 다 넣은 뒤에야 진짜 숫자로 고침.
 * 중간에 멈추면 그 묶음은 "모았음"으로 안 세어져 "지난달 아직 안 모음" 알림이 꺼지지 않음. 고른 줄이 0개여도 묶음은 남김.
 */
export async function saveAiReceipts(input: AiSaveInput): Promise<AiSaveResult> {
  const u = await requireUser();
  const g = await gate(u, input?.by);
  if (!g.ok) return g;
  const picks = readPicks(input?.picks);
  if (!picks || typeof input.text !== 'string' || !/^[0-9a-f]{64}$/.test(String(input.fingerprint))) return fail('invalid');
  const t0 = Date.now();

  let batchId: string;
  let plan: ReturnType<typeof planSave>;
  let finish: (saved: { inserted: number; updated: number }) => Promise<void>;
  try {
    const parsed = parseAiImport(input.text, kstTodayYmd());
    if (!parsed.ok) return fail(parsed.code, parsed.error);
    const fingerprint = fingerprintOf(parsed);
    if (fingerprint !== input.fingerprint) return fail('stale');
    const rows = await judge(parsed);
    const preview = countVerdicts(rows, parsed.skipped);
    plan = planSave(rows, picks);
    batchId = await insertBatch({
      fingerprint,
      mailboxes: parsed.mailboxes,
      periodFrom: parsed.period.from,
      periodTo: parsed.period.to,
      collectedAt: parsed.collectedAt,
      asideSession: parsed.envelope.session,
      counts: batchCounts(preview, { inserted: 0, updated: 0 }, true),
      by: g.by,
    });
    const id = batchId;
    finish = (saved) => finishBatch(id, batchCounts(preview, saved, isIncompleteRun(parsed.envelope)));
  } catch (err) {
    return failFrom(err, '저장 시작 실패');
  }

  let inserted = 0;
  let updated = 0;
  let conflicted = plan.conflicted;
  try {
    inserted = await insertReceipts(plan.inserts, batchId, g.by);
    for (const one of plan.updates) {
      if (await applyUpdatePlan(one)) updated++;
      else conflicted++;
    }
  } catch (err) {
    return failFrom(err, `저장 중간에 멈춤 새로=${inserted} 고침=${updated}`, 'interrupted');
  }
  try {
    await finish({ inserted, updated });
  } catch (err) {
    return failFrom(err, `묶음 마무리 실패 새로=${inserted} 고침=${updated}`, 'batch_unfinished');
  }
  const alreadyThere = plan.alreadyThere + (plan.inserts.length - inserted);
  console.info(`[ai-receipts] 저장 code=ok 새로=${inserted} 고침=${updated} 이미=${alreadyThere} 겹침=${conflicted} ms=${Date.now() - t0}`);
  return { ok: true, batchId, inserted, updated, skipped: plan.skipped, alreadyThere, conflicted };
}

// ───────── 목록 ─────────

/** 3) 기간 안 영수증 전부 + 환율(사람이 넣은 것 + 날짜별) + 오늘(한국) */
export async function listAiReceipts(input: AiListInput): Promise<AiListResult> {
  const u = await requireUser();
  const g = await gate(u);
  if (!g.ok) return g;
  const day = (v: unknown) => (v === null || v === undefined ? null : readYmd(v));
  const from = day(input?.from);
  const to = day(input?.to);
  if ((input?.from && !from) || (input?.to && !to)) return fail('invalid');
  const t0 = Date.now();
  try {
    const today = kstTodayYmd();
    const [rows, fxRows, days] = await Promise.all([listReceiptRows(from, to), readFxRows(), loadDailyUsdKrw(today)]);
    console.info(`[ai-receipts] 목록 code=ok 줄=${rows.length} ms=${Date.now() - t0}`);
    return { ok: true, rows, fx: fxFromRows(fxRows, days), fxRows, today };
  } catch (err) {
    return failFrom(err, '목록 실패');
  }
}

/** 9) 올린 묶음 최근 것부터(200개) */
export async function listAiImportBatches(): Promise<AiBatchListResult> {
  const u = await requireUser();
  const g = await gate(u);
  if (!g.ok) return g;
  try {
    return { ok: true, batches: await listBatchRows({ limit: 200 }), today: kstTodayYmd() };
  } catch (err) {
    return failFrom(err, '묶음 목록 실패');
  }
}

// ───────── 줄 하나 고치기·빼기·되살리기 ─────────

function rowResult(r: AiRowWrite): AiRowResult {
  return r.kind === 'ok' ? { ok: true, row: r.row } : fail(r.kind);
}

const LABEL: Record<string, string> = { ...AI_FIELD_LABEL, receiptNo: '영수증 번호', mailDate: '메일 날짜' };
const fieldErrors = (errors: readonly AiFieldError[]): Fail =>
  fail('invalid', errors.map((e) => `${LABEL[e.field] ?? e.field} — ${e.error}`).join(' / '));

/** 4) 고치기 — 실제로 달라진 칸만. 하나도 안 달라도 "확인했어요"로 저장(상태 ok, 확인 필요 이유 비움) */
export async function updateAiReceipt(input: AiUpdateInput): Promise<AiRowResult> {
  const u = await requireUser();
  const g = await gate(u, input?.by);
  if (!g.ok) return g;
  const id = parseUuid(input?.id);
  const expected = stamp(input?.expectedUpdatedAt);
  if (!id || !expected || !isObject(input.patch)) return fail('invalid');
  const cleaned = cleanEditPatch(input.patch as AiEditPatch, kstTodayYmd());
  if (!cleaned.ok) return fieldErrors(cleaned.errors);
  try {
    const row = await readReceipt(id);
    if (!row) return fail('not_found');
    if (row.updatedAt !== expected) return fail('conflict');
    if (row.state === 'void') return fail('invalid', '숫자에서 뺀 영수증이에요 — 되살린 뒤 고쳐 주세요.');
    const changed = (Object.keys(cleaned.patch) as AiEditField[]).filter((k) => cleaned.patch[k] !== row[k]);
    const patch: AiEditPatch & { kind?: AiKind } = Object.fromEntries(changed.map((k) => [k, cleaned.patch[k]]));
    if (changed.includes('vendorKey') || changed.includes('product')) {
      patch.kind = kindOf(patch.vendorKey ?? row.vendorKey, patch.product ?? row.product, row.subject);
    }
    return rowResult(
      await saveEdit({ id, expectedUpdatedAt: expected, patch, editedFields: [...new Set([...row.editedFields, ...changed])], by: g.by }),
    );
  } catch (err) {
    return failFrom(err, '고치기 실패');
  }
}

/** 5) 숫자에서 빼기(지우지 않음) — 이유 필수 */
export async function voidAiReceipt(input: AiVoidInput): Promise<AiRowResult> {
  const u = await requireUser();
  const g = await gate(u, input?.by);
  if (!g.ok) return g;
  const id = parseUuid(input?.id);
  const expected = stamp(input?.expectedUpdatedAt);
  if (!id || !expected) return fail('invalid');
  const reason = cleanText(input.reason);
  if (!reason) return fail('invalid', '숫자에서 빼는 이유를 골라 주세요.');
  if ([...reason].length > AI_TEXT_MAX.voidReason) return fail('invalid', `이유는 ${AI_TEXT_MAX.voidReason}자까지 적을 수 있어요.`);
  if (maskSensitive(reason).masked) return fail('invalid', '이유에 메일 주소·카드 번호·전화번호는 적지 말아 주세요.');
  try {
    const row = await readReceipt(id);
    if (!row) return fail('not_found');
    if (row.updatedAt !== expected) return fail('conflict');
    if (row.state === 'void') return fail('invalid', '이미 숫자에서 뺀 영수증이에요.');
    return rowResult(await saveState({ id, expectedUpdatedAt: expected, state: 'void', voidReason: reason, by: g.by }));
  } catch (err) {
    return failFrom(err, '빼기 실패');
  }
}

/** 6) 되살리기 — 확인 필요 이유가 남아 있으면 check, 아니면 ok */
export async function restoreAiReceipt(input: AiRestoreInput): Promise<AiRowResult> {
  const u = await requireUser();
  const g = await gate(u, input?.by);
  if (!g.ok) return g;
  const id = parseUuid(input?.id);
  const expected = stamp(input?.expectedUpdatedAt);
  if (!id || !expected) return fail('invalid');
  try {
    const row = await readReceipt(id);
    if (!row) return fail('not_found');
    if (row.updatedAt !== expected) return fail('conflict');
    if (row.state !== 'void') return fail('invalid', '숫자에서 뺀 영수증이 아니에요 — 화면을 다시 읽어 주세요.');
    const state = row.checkReasons.length > 0 ? 'check' : 'ok';
    return rowResult(await saveState({ id, expectedUpdatedAt: expected, state, voidReason: '', by: g.by }));
  } catch (err) {
    return failFrom(err, '되살리기 실패');
  }
}

// ───────── 직접 넣기 ─────────

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const numOrNull = (v: unknown) => (typeof v === 'number' ? v : null);

/** 화면 값 → 빠짐없는 AiAddInput(빠진 칸은 검사에 걸리는 값으로 — cleanManualReceipt 가 칸마다 이유를 말해 줌) */
function readAddInput(v: unknown): AiAddInput | null {
  if (!isObject(v)) return null;
  return {
    mailbox: text(v.mailbox) as AiMailbox | '',
    mailDate: text(v.mailDate) || null,
    vendorKey: text(v.vendorKey),
    product: text(v.product),
    kindOverride: (text(v.kindOverride) || null) as AiKind | null,
    receiptNo: text(v.receiptNo),
    paidOn: text(v.paidOn),
    currency: text(v.currency),
    subtotal: numOrNull(v.subtotal),
    tax: numOrNull(v.tax),
    total: typeof v.total === 'number' ? v.total : 0,
    seats: numOrNull(v.seats),
    cardLast4: text(v.cardLast4),
    krwActual: numOrNull(v.krwActual),
    note: text(v.note),
    confirmSameDay: v.confirmSameDay === true,
  };
}

/**
 * 7) 직접 넣기 — 같은 영수증 번호가 있으면 늘 duplicate(서비스가 달리 적힌 줄까지), 같은 날 같은 금액이 있으면 처음엔 same_day →
 * 사람이 "따로 낸 돈이 맞아요"로 확인하면(confirmSameDay) 다음 번호(#n)로 넣음.
 */
export async function addAiReceipt(input: AiAddInput): Promise<AiRowResult> {
  const u = await requireUser();
  const g = await gate(u, input?.by);
  if (!g.ok) return g;
  const add = readAddInput(input);
  if (!add) return fail('invalid');
  const cleaned = cleanManualReceipt(add, kstTodayYmd());
  if (!cleaned.ok) return fieldErrors(cleaned.errors);
  const { receipt, kindOverride, krwActual } = cleaned;
  try {
    const base = dedupBase(receipt);
    const no = receipt.receiptNo;
    const [have, dayKeys] = await Promise.all([
      lookupExisting({ keys: no ? [base] : [], receiptNos: no ? [no] : [], paidFrom: receipt.paidOn, paidTo: receipt.paidOn }),
      no ? [] : readKeysStartingWith(`${base}#`),
    ]);
    const { key, clash } = manualDedupKey(receipt, no ? have.byKey.map((e) => e.dedupKey) : dayKeys);
    const similar = similarExisting(receipt, [...have.byReceiptNo, ...have.byPaidOn]);
    if (clash === 'duplicate' || similar.some((s) => s.by === 'receipt_no')) {
      return have.byKey.some((e) => e.state === 'void')
        ? fail('duplicate', '같은 영수증 번호가 "숫자에서 뺀 것"에 있어요 — 그 줄을 되살려 주세요.')
        : fail('duplicate', '같은 영수증 번호가 이미 있어요 — 영수증 목록에서 찾아 주세요.');
    }
    if ((clash === 'same_day' || similar.length > 0) && !add.confirmSameDay) return fail('same_day');
    const r = await insertManual({ dedupKey: key, receipt, kindOverride, krwActual, by: g.by });
    if (r.kind === 'duplicate') return fail('duplicate', '방금 같은 영수증이 들어왔어요 — 화면을 다시 읽어 확인해 주세요.');
    console.info('[ai-receipts] 직접 넣기 code=ok');
    return { ok: true, row: r.row };
  } catch (err) {
    return failFrom(err, '직접 넣기 실패');
  }
}

// ───────── 환율 ─────────

/** 8) 환율 넣기 — rate null 이면 그 달 환율 지우기(기본 환율은 못 지움) */
export async function setAiFx(input: AiSetFxInput): Promise<AiSetFxResult> {
  const u = await requireUser();
  const g = await gate(u, input?.by);
  if (!g.ok) return g;
  const key = input?.key;
  if (typeof key !== 'string' || !isFxKey(key)) return fail('invalid');
  let rate: number | null = null;
  if (input.rate === null) {
    if (key === 'base') return fail('invalid', '기본 환율은 지울 수 없어요 — 다른 숫자로 바꿔 주세요.');
  } else {
    rate = typeof input.rate === 'number' ? Math.round(input.rate * 100) / 100 : NaN;
    if (!isValidRate(rate)) return fail('invalid', `환율은 ${AI_FX_MIN}~${AI_FX_MAX} 사이 숫자로 적어 주세요(1달러가 몇 원인지).`);
  }
  try {
    await saveFx(key, rate, g.by);
    const [fxRows, days] = await Promise.all([readFxRows(), loadDailyUsdKrw(kstTodayYmd())]);
    return { ok: true, fx: fxFromRows(fxRows, days), fxRows };
  } catch (err) {
    return failFrom(err, '환율 저장 실패');
  }
}
