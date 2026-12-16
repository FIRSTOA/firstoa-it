/**
 * AI 구독 결제 — 중복 열쇠(AM9) · 이미 있는 줄과 견줘 판정(AM10·AM11) · 저장 계획 · 지문 재료. 순수(DB·시계·해시 없음). 로그 없음.
 * 설계 docs/tasks/2026-12-15-ai-subscription-mail.md AM9~AM11 · §4-1.
 *
 * ── 서버가 부르는 순서(미리보기·저장 둘 다 같은 글로 처음부터) ──
 *   const parsed = parseAiImport(text, today);                 // importParse
 *   const keyed  = assignDedupKeys(parsed.rows);
 *   const plan   = lookupPlan(keyed);                          // 무엇을 DB 에서 읽을지
 *   const have: AiExistingLookup = { byKey, byReceiptNo, byPaidOn };   // 세 번 다 읽음(types.ts AiExistingLookup 주석)
 *   const rows   = judgeRows(keyed, have);                     // 미리보기 표
 *   const fp     = createHash('sha256').update(canonicalBatchText(parsed), 'utf8').digest('hex');   // 해시는 서버가
 *   (저장) const save = planSave(rows, picks);
 * 해시를 여기서 안 하는 까닭: node:crypto 를 import 하면 화면 묶음에 이 파일이 못 들어감 → 정리한 글자만 만들고 sha256 은 서버 액션이.
 *
 * ── 중복 열쇠 ──
 *   번호 있음 `서비스|영수증번호` · 번호 없음 `n:서비스|결제일|통화|합계(소수 2자리)#n`.
 *   #n 은 **하나뿐이어도 늘 #1**: 처음엔 1건, 다음엔 2건이 올라오면 앞의 것이 같은 열쇠여야 새 줄이 하나만 생김.
 *   #n 은 **메일함마다 따로** 셈: 같은 영수증이 두 메일함에 온 것을 두 건으로 세지 않게(그때는 cross_mailbox 로 알림).
 *   모르는 서비스는 서비스 자리에 `?적힌글자` — 나중에 사전에 서비스를 더하면 열쇠가 달라지므로 아래 similarTo 가 번호·금액으로 한 번 더 찾음.
 *   DB 한도 200자: 서비스 ≤ 41(모르면 ≤ 61) + 번호 ≤ 60, 또는 날짜·금액·#n 이라 늘 안 넘음.
 */
import { addDaysYmd } from '@/lib/contracts/renewal';
import { AI_COMPARED_FIELDS } from './types';
import type {
  AiBatchCounts,
  AiCheckReason,
  AiComparedField,
  AiExistingLookup,
  AiExistingRow,
  AiFieldChange,
  AiKind,
  AiParsedBatch,
  AiParsedRow,
  AiPreviewCounts,
  AiPreviewRow,
  AiReceiptClean,
  AiReceiptState,
  AiSavePick,
  AiSimilar,
  AiSkipCount,
} from './types';
import { kindOf } from './vendors';

// ═════════════════════════ 열쇠 ═════════════════════════

/** 글자·숫자만 소문자로(서비스 글자·상품 비교용) */
function plain(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** 열쇠의 서비스 자리 — 사전 열쇠, 모르면 `?적힌글자`(60자) */
function vendorPart(r: Pick<AiReceiptClean, 'vendorKey' | 'vendorText'>): string {
  return r.vendorKey || `?${[...plain(r.vendorText)].slice(0, 60).join('')}`;
}

type KeySource = Pick<AiReceiptClean, 'vendorKey' | 'vendorText' | 'receiptNo' | 'paidOn' | 'currency' | 'total'>;

/** #n 을 뺀 열쇠 앞부분. 번호가 있으면 이것이 열쇠 그대로 */
export function dedupBase(r: KeySource): string {
  return r.receiptNo ? `${vendorPart(r)}|${r.receiptNo}` : `n:${vendorPart(r)}|${r.paidOn}|${r.currency}|${r.total.toFixed(2)}`;
}
const keyOf = (r: KeySource, n: number) => (r.receiptNo ? dedupBase(r) : `${dedupBase(r)}#${n}`);

/** 열쇠를 붙인 줄 */
export type AiKeyedRow = AiParsedRow & {
  /** 중복 열쇠. 못 읽은 줄은 `row:<index>` */
  key: string;
  /** 이 글 안의 앞줄과 같은 영수증이면 그 줄의 index(이 줄은 저장 안 함) */
  sameAs: number | null;
};

const CONF_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2, '': 3 };

/**
 * 줄마다 중복 열쇠 — 번호 없는 같은 열쇠는 메일함 안에서 메일 날짜·제목·상품 순으로 #1·#2(다시 올려도 같은 번호).
 * 같은 열쇠가 이 글 안에 또 있으면 하나만 남김(자신 있는 줄 → 앞줄). 남긴 줄과 값이 다르면 batch_conflict, 번호 없이 두 메일함에 있으면 cross_mailbox.
 * numbers(자동 받기만) = 번호 없는 줄의 #n 을 이미 정한 것(줄 index → n — autoCopies.placeRows). 그 줄은 메일함을 안 나누고 이 번호를 그대로 씀.
 */
export function assignDedupKeys(rows: readonly AiParsedRow[], numbers?: ReadonlyMap<number, number>): AiKeyedRow[] {
  const out = new Map<number, AiKeyedRow>();
  const groups = new Map<string, AiParsedRow[]>();
  for (const r of rows) {
    if (!r.receipt) {
      out.set(r.index, { ...r, key: `row:${r.index}`, sameAs: null });
      continue;
    }
    const n = r.receipt.receiptNo ? undefined : numbers?.get(r.index);
    if (n !== undefined) {
      out.set(r.index, { ...r, reasons: n > 1 ? addReason(r.reasons, 'same_day_same_amount') : r.reasons, key: keyOf(r.receipt, n), sameAs: null });
      continue;
    }
    const g = r.receipt.receiptNo ? `#${r.index}` : `${r.receipt.mailbox} ${dedupBase(r.receipt)}`;
    groups.set(g, [...(groups.get(g) ?? []), r]);
  }
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  for (const list of groups.values()) {
    list.sort((a, b) => {
      const [x, y] = [a.receipt!, b.receipt!];
      return cmp(x.mailDate ?? '', y.mailDate ?? '') || cmp(x.subject, y.subject) || cmp(x.product, y.product) || a.index - b.index;
    });
    list.forEach((r, i) => {
      const reasons = i > 0 ? addReason(r.reasons, 'same_day_same_amount') : r.reasons;
      out.set(r.index, { ...r, reasons, key: keyOf(r.receipt!, i + 1), sameAs: null });
    });
  }
  // 같은 열쇠 하나만 남기기
  const byKey = new Map<string, AiKeyedRow[]>();
  for (const r of out.values()) if (r.receipt) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    const [keep, ...rest] = [...list].sort((a, b) => CONF_ORDER[a.receipt!.confidence] - CONF_ORDER[b.receipt!.confidence] || a.index - b.index);
    let reasons = keep.reasons;
    for (const r of rest) {
      r.sameAs = keep.index;
      if (diffFields(keep.receipt!, r.receipt!).length > 0) reasons = addReason(reasons, 'batch_conflict');
      if (!r.receipt!.receiptNo && r.receipt!.mailbox !== keep.receipt!.mailbox) reasons = addReason(reasons, 'cross_mailbox');
    }
    keep.reasons = reasons;
  }
  return rows.map((r) => out.get(r.index)!);
}

function addReason(list: readonly AiCheckReason[], code: AiCheckReason): AiCheckReason[] {
  return list.includes(code) ? [...list] : [...list, code];
}

/** 서버가 DB 에서 읽을 것 — 세 가지를 **다** 읽어 AiExistingLookup 으로 넘길 것 */
export type AiLookupPlan = {
  /** dedup_key in (…) — 200개씩 */
  keys: string[];
  /** receipt_no in (…) — 200개씩(서비스와 상관없이) */
  receiptNos: string[];
  /** paid_on 사이(포함, 앞뒤 하루씩 넓힘 — similarBy 의 하루 차이) — 끝까지 페이지로. 둘 다 null 이면 읽을 것 없음 */
  paidFrom: string | null;
  paidTo: string | null;
};

export function lookupPlan(rows: readonly AiKeyedRow[]): AiLookupPlan {
  const rs = rows.filter((r) => r.receipt);
  const days = rs.map((r) => r.receipt!.paidOn).sort();
  return {
    keys: [...new Set(rs.map((r) => r.key))],
    receiptNos: [...new Set(rs.map((r) => r.receipt!.receiptNo).filter(Boolean))],
    paidFrom: days.length ? addDaysYmd(days[0], -1) : null,
    paidTo: days.length ? addDaysYmd(days[days.length - 1], 1) : null,
  };
}

// ═════════════════════════ 견주기 ═════════════════════════

type Comparable = Pick<AiReceiptClean, AiComparedField>;

/**
 * 두 줄에서 다른 칸 — after 가 비었으면(이번엔 못 읽음) 다름으로 안 봄. 상품은 띄어쓰기·기호·대소문자 무시.
 */
function diffFields(before: Comparable, after: Comparable): AiComparedField[] {
  return AI_COMPARED_FIELDS.filter((f) => {
    const [a, b] = [before[f], after[f]];
    if (b === null || b === '') return false;
    if (a === null || a === '') return true;
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) > 0.005;
    return f === 'product' ? plain(String(a)) !== plain(String(b)) : a !== b;
  });
}

/** 사람이 정한 칸인지 — 고친 칸(edited_fields), 직접 넣은 줄은 값이 있는 칸 전부 */
function isLocked(e: AiExistingRow, f: AiComparedField): boolean {
  return e.editedFields.includes(f) || (e.source === 'manual' && e[f] !== null && e[f] !== '');
}

/** 영수증 번호 꼴 — 숫자만(Stripe 영수증 번호) / 글자 섞임(청구서 번호). 같은 결제에 번호가 둘 다 있어 번갈아 적을 수 있음 */
const noShape = (no: string) => (/^[\d-]+$/.test(no) ? 'digits' : 'mixed');

type SimilarSide = KeySource;

/**
 * 열쇠는 다르지만 같은 결제일 수 있는지(자동으로 합치지 않음 — 사람이 봄).
 *  - receipt_no: 영수증 번호가 같음(서비스가 달리 적혔어도 — 모르는 서비스로 저장한 뒤 사전에 더한 경우·사람이 서비스를 고친 경우)
 *  - amount: 결제일·통화·합계가 같고 서비스가 같거나 한쪽이 모르는 서비스이며, **한쪽에 번호가 없거나 번호 꼴이 다름**
 *    (둘 다 같은 꼴의 다른 번호 = 같은 날 두 번 낸 것 — API 충전에서 흔하므로 의심하지 않음)
 * nearDay = 하루 차이도 같은 날로 봄 — 이미 저장된 줄과 견줄 때만. 번호 없는 OpenAI 충전 메일은 결제일이 안 적혀 있어, 다시 모을 때
 *   미국 날짜/한국 날짜로 하루 달리 적히면 열쇠가 달라져 같은 돈이 두 번 들어옴(매달 모으기는 지난달을 겹쳐 모으므로 실제로 생김).
 */
export function similarBy(a: SimilarSide, b: SimilarSide, nearDay = false): AiSimilar['by'] | null {
  if (a.receiptNo && a.receiptNo === b.receiptNo) return 'receipt_no';
  const dayOk = a.paidOn === b.paidOn || (nearDay && (addDaysYmd(a.paidOn, 1) === b.paidOn || addDaysYmd(a.paidOn, -1) === b.paidOn));
  if (!dayOk || a.currency !== b.currency || Math.abs(a.total - b.total) > 0.005) return null;
  const known = a.vendorKey && b.vendorKey;
  if (known ? a.vendorKey !== b.vendorKey : !a.vendorKey && !b.vendorKey && vendorPart(a) !== vendorPart(b)) return null;
  if (a.receiptNo && b.receiptNo && noShape(a.receiptNo) === noShape(b.receiptNo)) return null;
  return 'amount';
}

function similarView(x: SimilarSide, by: AiSimilar['by'], id: string | null, index: number | null): AiSimilar {
  return { id, index, by, paidOn: x.paidOn, receiptNo: x.receiptNo, vendorKey: x.vendorKey, vendorText: x.vendorText, currency: x.currency, total: x.total };
}

/**
 * 이미 있는 줄 중 같은 결제일 수 있는 것(최대 5). 뺀 줄(void)·같은 열쇠 무리(#n 만 다름)는 안 봄.
 * nearDay(e) 가 false 인 줄은 하루 차이를 안 봐줌 — 이 글의 다른 줄이 이미 그 줄과 짝이면(judgeRows) 이 줄은 다음 날 또 낸 것.
 * 직접 넣기(addAiReceipt)에서도 서버가 저장 전에 불러 화면에 알릴 수 있음 — existing = 그 번호·그 결제일로 읽은 줄.
 */
export function similarExisting(r: KeySource, existing: readonly AiExistingRow[], nearDay: (e: AiExistingRow) => boolean = () => true): AiSimilar[] {
  const base = dedupBase(r);
  const seen = new Set<string>();
  const out: AiSimilar[] = [];
  for (const e of existing) {
    if (seen.has(e.id) || e.state === 'void' || e.dedupKey.replace(/#\d+$/, '') === base) continue;
    seen.add(e.id);
    const by = similarBy(r, e, nearDay(e));
    if (by) out.push(similarView(e, by, e.id, null));
  }
  return out.slice(0, 5);
}

// ═════════════════════════ 판정 ═════════════════════════

/**
 * 미리보기 표(AM11). have = lookupPlan 이 시킨 세 가지를 전부 읽은 것.
 * - 같은 열쇠가 DB 에 있음 → 다른 칸이 없거나 전부 사람이 정한 칸이면 same, 아니면 changed. 숫자에서 뺀 줄(void)은 늘 same(되살리지 않음).
 * - 없음 → 번호로도·결제일+통화+합계로도 한 번 더 찾아 possible_duplicate → check + **처음 ☑ 꺼짐**.
 */
export function judgeRows(rows: readonly AiKeyedRow[], have: AiExistingLookup): AiPreviewRow[] {
  const byKey = new Map<string, AiExistingRow>();
  const all = [...have.byKey, ...have.byReceiptNo, ...have.byPaidOn];
  for (const e of all) byKey.set(e.dedupKey, e);
  const keysHere = new Set(rows.map((r) => r.key));

  return rows.map((r): AiPreviewRow => {
    const row: AiPreviewRow = {
      index: r.index, key: r.key, verdict: 'unreadable', reasons: r.reasons, unreadable: r.unreadable, hint: r.hint, receipt: r.receipt,
      changes: [], existing: null, sameIn: null, similar: [], pickable: false, defaultPick: false,
    };
    if (!r.receipt) return row;
    if (r.sameAs !== null) return { ...row, verdict: 'same', sameIn: 'batch' };

    const e = byKey.get(r.key);
    if (e) {
      const now = r.receipt;
      const changes: AiFieldChange[] = diffFields(e, now).map((f) => ({ field: f, before: e[f], after: now[f], locked: isLocked(e, f) }));
      const changed = e.state !== 'void' && changes.some((c) => !c.locked);
      return {
        ...row, verdict: changed ? 'changed' : 'same', sameIn: changed ? null : 'db', changes,
        existing: { id: e.id, state: e.state, updatedAt: e.updatedAt, reviewed: e.editedAt !== null }, pickable: changed,
      };
    }

    const similar = [...similarExisting(r.receipt, all, (e) => !keysHere.has(e.dedupKey)), ...similarInBatch(r, rows)].slice(0, 5);
    const reasons = similar.length > 0 ? addReason(r.reasons, 'possible_duplicate') : r.reasons;
    return { ...row, verdict: reasons.length > 0 ? 'check' : 'new', reasons, similar, pickable: true, defaultPick: similar.length === 0 };
  });
}

/**
 * 이 글 안의 다른 줄과 같은 결제일 수 있는지 — 두 줄 중 **덜 확실한 한 줄만** 표시(둘 다 ☑ 가 꺼지면 그 돈이 통째로 빠짐).
 * 덜 확실한 쪽 = 번호 없음 → 모르는 서비스 → 뒷줄.
 */
function similarInBatch(r: AiKeyedRow, rows: readonly AiKeyedRow[]): AiSimilar[] {
  const x = r.receipt!;
  const weak = (a: AiKeyedRow): string => `${a.receipt!.receiptNo ? 0 : 1}${a.receipt!.vendorKey ? 0 : 1}${String(a.index).padStart(6, '0')}`;
  const out: AiSimilar[] = [];
  for (const o of rows) {
    if (o === r || !o.receipt || o.sameAs !== null || dedupBase(o.receipt) === dedupBase(x) || weak(o) > weak(r)) continue;
    const by = similarBy(x, o.receipt);
    if (by) out.push(similarView(o.receipt, by, null, o.index));
  }
  return out;
}

/** 미리보기 숫자 */
export function countVerdicts(rows: readonly AiPreviewRow[], skipped: readonly AiSkipCount[]): AiPreviewCounts {
  const c: AiPreviewCounts = { new: 0, same: 0, changed: 0, check: 0, unreadable: 0, skipped: skipped.reduce((s, x) => s + x.count, 0) };
  for (const r of rows) c[r.verdict]++;
  return c;
}

/** 묶음 기록 숫자(it_ai_import_batches.counts — 숫자만) */
export function batchCounts(preview: AiPreviewCounts, saved: { inserted: number; updated: number }, incomplete: boolean): AiBatchCounts {
  return { ...preview, inserted: saved.inserted, updated: saved.updated, incomplete: incomplete ? 1 : 0 };
}

// ═════════════════════════ 저장 계획 ═════════════════════════

export type AiInsertPlan = {
  dedupKey: string;
  receipt: AiReceiptClean;
  state: Exclude<AiReceiptState, 'void'>;
  checkReasons: AiCheckReason[];
  /** 메일 받은 시각 'HH:MM'(자동 받기만 — 안 주면 칸을 안 보냄) */
  mailTime?: string | null;
};
export type AiUpdatePlan = {
  id: string;
  /** 조건부 update 의 updated_at(글자 그대로) */
  expectedUpdatedAt: string;
  /** 바꿀 칸만 — 사람이 정한 칸은 빠져 있음 */
  fields: Partial<Pick<AiReceiptClean, AiComparedField>> & { kind?: AiKind };
  /** null = 상태·이유를 건드리지 않음(사람이 이미 확인한 줄) */
  review: { state: 'ok' | 'check'; checkReasons: AiCheckReason[] } | null;
};
export type AiSavePlan = {
  inserts: AiInsertPlan[];
  updates: AiUpdatePlan[];
  /** 안 고른 줄·같음·못 읽음 */
  skipped: number;
  /** 새 줄로 골랐는데 그 사이 이미 들어와 있음 */
  alreadyThere: number;
  /** 바뀜 줄을 골랐는데 그 사이 다른 사람이 고침 */
  conflicted: number;
};

/**
 * 고른 것 → 넣을 줄·고칠 줄. rows = **저장 때 같은 글을 다시 읽고 DB 도 다시 읽어** 만든 judgeRows 결과(화면이 보낸 줄을 쓰지 않음).
 * 모르는 열쇠를 고른 것은 무시(세지 않음) — 지문이 같으면 생기지 않음.
 */
export function planSave(rows: readonly AiPreviewRow[], picks: readonly AiSavePick[]): AiSavePlan {
  const want = new Map(picks.map((p) => [p.key, p.expectedUpdatedAt]));
  const plan: AiSavePlan = { inserts: [], updates: [], skipped: 0, alreadyThere: 0, conflicted: 0 };
  for (const r of rows) {
    const expected = want.get(r.key);
    if (expected === undefined || !r.receipt || r.sameIn === 'batch') {
      plan.skipped++;
      continue;
    }
    const { receipt } = r;
    if (r.verdict === 'new' || r.verdict === 'check') {
      plan.inserts.push({ dedupKey: r.key, receipt, state: r.reasons.length > 0 ? 'check' : 'ok', checkReasons: r.reasons });
    } else if (expected === null) {
      plan.alreadyThere++;
    } else if (r.verdict !== 'changed' || !r.existing || r.existing.updatedAt !== expected) {
      plan.conflicted++;
    } else {
      const fields: Record<string, unknown> = {};
      for (const c of r.changes) if (!c.locked) fields[c.field] = receipt[c.field];
      if ('product' in fields) fields.kind = kindOf(receipt.vendorKey, receipt.product, receipt.subject);
      const reviewed = r.existing.state === 'ok' && r.existing.reviewed;
      plan.updates.push({
        id: r.existing.id,
        expectedUpdatedAt: expected,
        fields: fields as AiUpdatePlan['fields'],
        review: reviewed ? null : { state: r.reasons.length > 0 ? 'check' : 'ok', checkReasons: r.reasons },
      });
    }
  }
  return plan;
}

// ═════════════════════════ 직접 넣기 ═════════════════════════

/**
 * 직접 넣는 줄의 열쇠. takenKeys = DB 에 이미 있는 열쇠들 — 번호가 있으면 `.eq('dedup_key', dedupBase(receipt))`,
 * 없으면 `.like('dedup_key', dedupBase(receipt) + '#%')` 로 읽어 넘김(더 많이 잡혀도 됨 — 여기서 글자까지 같은 것만 봄).
 * clash: 'duplicate' = 같은 영수증 번호가 이미 있음(넣지 않음) · 'same_day' = 번호 없이 같은 날 같은 금액이 이미 있음
 * (사람이 "따로 낸 돈이 맞아요"라고 하면 — confirmSameDay — 이 key 로 넣어도 됨: 비어 있는 다음 #n).
 */
export function manualDedupKey(receipt: AiReceiptClean, takenKeys: readonly string[]): { key: string; clash: 'duplicate' | 'same_day' | null } {
  const taken = new Set(takenKeys);
  if (receipt.receiptNo) {
    const key = keyOf(receipt, 1);
    return { key, clash: taken.has(key) ? 'duplicate' : null };
  }
  let n = 1;
  while (taken.has(keyOf(receipt, n))) n++;
  return { key: keyOf(receipt, n), clash: n > 1 ? 'same_day' : null };
}

// ═════════════════════════ 지문 ═════════════════════════

/**
 * 묶음 지문의 재료 글자 — 서버가 sha256(hex) 로. 정리한 줄·기간·메일함만 담음(모은 시각·어사이드 대화 번호·설명 글은 뺌 →
 * 같은 내용을 다시 모아 올려도 "이미 올린 묶음"). 줄 순서는 상관없음.
 */
export function canonicalBatchText(b: AiParsedBatch): string {
  const line = (r: AiParsedRow): string => {
    const x = r.receipt;
    return JSON.stringify(
      x
        ? [x.mailbox, x.mailDate, x.fromDomain, x.subject, x.vendorKey, x.vendorText, x.product, x.receiptNo, x.paidOn, x.currency, x.subtotal, x.tax,
           x.total, x.amountText, x.seats, x.cardLast4, x.confidence, x.note, [...r.reasons].sort()]
        : ['!', r.unreadable, r.hint],
    );
  };
  return JSON.stringify({
    v: 1,
    period: [b.period.from, b.period.to],
    mailboxes: b.mailboxes,
    incomplete: b.warnings.includes('outcome_not_completed'),
    skipped: b.skipped.map((s) => [s.reason, s.count]).sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1)),
    rows: b.rows.map(line).sort(),
  });
}
