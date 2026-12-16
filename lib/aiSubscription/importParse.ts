/**
 * AI 구독 결제 — 붙여 넣은 글(어사이드 답·CSV) → 검사·가리기를 끝낸 줄. 순수(DB·fetch·시계 없음, 오늘은 인자). 로그 없음.
 * 설계 docs/tasks/2026-12-15-ai-subscription-mail.md §3-5 · §4-2 · AM6·AM7·AM11·AM14 · 부록 A.
 *
 * 글 찾기: 겉봉투 `{session, outcome, answer}`(어사이드 CLI)째 · 앞뒤 설명 글 · ```json 울타리가 섞여도 `"schema":"ai-receipts/1"` 덩어리를 찾음.
 *   없으면 CSV(머리줄 AI_CSV_COLUMNS 이름 — 쉼표 또는 엑셀에서 바로 복사한 탭). .xlsx 파일은 화면이 CSV 글자로 바꿔 넘김(여기서 xlsx 를 안 읽음).
 * 덩어리가 여럿일 때(AM14 "하나만"): 지시문의 본보기(날짜가 'YYYY-MM-DD' 글자 그대로)는 버림 → 남은 것이 내용까지 같으면 하나로 봄
 *   → 그래도 둘 이상이면 **고르지 않고** multiple_documents(어느 쪽이 맞는지 짐작하면 빠진 영수증을 못 알아챔).
 * 메일 내용은 믿을 수 없는 글 — 여기서는 글자로만 다룸(제어 글자·보이지 않는 글자 지움, 길이 자름, 가리기).
 *
 * **여기서 나간 receipt 는 supabase/ai_subscription_schema.sql(48번)의 검사를 전부 통과해야 함** — 여러 줄을 한 번에 넣으므로 한 줄만 걸려도
 *   그 묶음이 통째로 안 들어감. 저장할 수 없는 값(결제일·합계·통화)은 '못 읽음', 나머지는 비우거나 자르고 reasons 로 알림. SQL 검사를 바꾸면 여기도 같이.
 */
import { maskPhones } from '@/lib/itas/rules';
import { AI_AUTO_BOXES, AI_BOX_CHATGPT, AI_BOX_DAUM, AI_BOX_NEW } from './autoTypes';
import type { AiAutoBox, AiAutoParsed, AiAutoRow, AiAutoWhy } from './autoTypes';
import { AI_SIGNAL_TEXT } from './outlookTypes';
import type { AiSignal, AiSignalType } from './outlookTypes';
import {
  AI_CSV_COLUMNS,
  AI_MAILBOXES,
  AI_PARSE_FAIL_TEXT,
  AI_PASTE_MAX_BYTES,
  AI_PASTE_MAX_ROWS,
  AI_RECEIPTS_SCHEMA,
  AI_SKIP_REASON_TEXT,
  AI_TEMPLATE_DATE,
  AI_TEXT_MAX,
} from './types';
import type {
  AiAddInput,
  AiCheckReason,
  AiConfidence,
  AiEditField,
  AiEditPatch,
  AiEnvelope,
  AiMailbox,
  AiParseFail,
  AiParseFailCode,
  AiParseResult,
  AiParseWarning,
  AiParsedBatch,
  AiParsedRow,
  AiRawReceipt,
  AiReceiptClean,
  AiSkipCount,
  AiSkipReason,
  AiUnreadableReason,
} from './types';
import { isVendorKey, kindOf, resolveVendorKey, vendorName } from './vendors';

// ───────── 확인 필요 기준값(§4-2) ─────────

/** 결제일과 메일 날짜가 이보다 많이 떨어지면 date_far */
export const DATE_FAR_DAYS = 40;
/** 이보다 크면 too_big */
export const TOO_BIG: Record<string, number> = { USD: 20_000, KRW: 30_000_000 };
export const SEATS_MAX = 10_000;
/** DB numeric(14,2) 한도 — 소수 2자리로 맞춘 값이 이것 이상이면 안 들어감(22003) */
const AMOUNT_LIMIT = 1_000_000_000_000;
const AMOUNT_EPS = 0.011;

// ═════════════════════════ 글자 정리·가리기 ═════════════════════════

// 제어 글자(\0 은 Postgres 가 거절) · 폭 없는 글자 · 글 방향 바꾸는 글자(화면 글자를 뒤집어 속임)
const INVISIBLE_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
/** 값이 없다는 뜻으로 적은 글자 — 번호 칸에 '없음'이 그대로 남으면 서로 다른 영수증이 한 줄이 됨 */
const BLANK_WORD_RE = /^(?:-+|—+|n\/?a|null|none|undefined|unknown|없음|모름|미상|해당\s*없음)$/i;
/** 가리기 전에 먼저 자르는 길이(아주 긴 칸에서 정규식이 느려지지 않게) */
const PRE_CUT = 2_000;

/** 글 칸 → 한 줄 글(NFKC·공백 하나로). 글자·숫자가 아니거나 '없음' 류면 '' */
export function cleanText(v: unknown): string {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  const s = String(v).slice(0, PRE_CUT).toWellFormed().normalize('NFKC').replace(INVISIBLE_RE, '').replace(/\s+/g, ' ').trim();
  return BLANK_WORD_RE.test(s) ? '' : s;
}

/** 글자 수(코드 포인트) 기준 자르기 — 그림 글자가 반으로 잘리지 않게 */
export function cutText(s: string, max: number): string {
  const cs = [...s];
  return cs.length <= max ? s : cs.slice(0, max).join('').trimEnd();
}

const EMAIL_RE = /[A-Z0-9._%+'-]{1,64}@[A-Z0-9-]{1,63}(?:\.[A-Z0-9-]{1,63})+/gi;
/** 12자리 넘게 이어진 숫자 */
const LONG_DIGITS_RE = /\d{13,}/g;
/** 띄어 쓴 카드 번호 4-4-4-(1~7) · 4-6-(4~5). 날짜 두 개(2026-12-03 2026-12-31)는 안 걸림 */
const CARD_RE = /(?<!\d)(?:\d{4}[ .-]{1,3}\d{4}[ .-]{1,3}\d{4}[ .-]{1,3}\d{1,7}|\d{4}[ .-]{1,3}\d{6}[ .-]{1,3}\d{4,5})(?!\d)/g;
/** 나라 번호 붙은 전화 `+1 (555) 010-0000` · 괄호 지역 번호 `(555) 010-0000`. 국내 꼴은 maskPhones(ITAS 와 같은 함수) */
const INTL_PHONE_RE = /(?<![\d+])\+\d{1,3}(?:[ .()-]{0,3}\d{2,4}){2,4}(?!\d)|\(\d{3}\)\s?\d{3}[ .-]\d{4}(?!\d)/g;

/**
 * 가리기(AM7) — 12자리 넘는 숫자 덩어리·메일 주소·전화 꼴. masked = 하나라도 가렸음.
 * 대표번호 꼴(1588-0000)은 안 가림: 사람 번호가 아니고, 4자리-4자리 영수증 번호와 꼴이 같아 번호를 망침.
 */
export function maskSensitive(s: string): { text: string; masked: boolean } {
  if (!s) return { text: '', masked: false };
  let t = s.replace(EMAIL_RE, '(메일 가림)').replace(CARD_RE, '(번호 가림)').replace(LONG_DIGITS_RE, '(번호 가림)').replace(INTL_PHONE_RE, '(전화 가림)');
  t = maskPhones(t);
  return { text: t, masked: t !== s };
}

/** 보낸 사람 글자 → 도메인만(소문자). `이름 <billing@example.com>`·`billing@example.com`·`example.com` 다 됨. 도메인 꼴이 아니면 '' */
export function fromDomainOf(v: unknown): string {
  const s = cleanText(v).toLowerCase();
  const at = s.lastIndexOf('@');
  const m = /^[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+/.exec(at >= 0 ? s.slice(at + 1) : s);
  return m && m[0].length <= AI_TEXT_MAX.fromDomain && /[a-z]/.test(m[0]) ? m[0] : '';
}

// ═════════════════════════ 날짜·숫자 ═════════════════════════

/** `2026-12-03`(엑셀이 바꾼 `2026/12/3`·`2026.12.3` 도) → 'YYYY-MM-DD'. 달력에 없는 날·다른 꼴은 null(짐작하지 않음) */
export function readYmd(v: unknown): string | null {
  const m = /^(\d{4})([-/.])\s?(\d{1,2})\2\s?(\d{1,2})\.?$/.exec(cleanText(v));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[3]), Number(m[4])];
  if (y < 2000 || mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  return `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** 두 날짜 사이 날 수(b − a) */
export function daysBetweenYmd(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** 숫자 칸 — 숫자 또는 `1234.5`·`1,234.50` 글자. 통화 기호가 붙은 글자는 받지 않음(amountText 자리). 없음 = null, 모양 틀림 = NaN */
function readNumber(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  const s = cleanText(v);
  if (!s) return typeof v === 'string' ? null : NaN;
  return /^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(s) ? Number(s.replace(/,/g, '')) : NaN;
}
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** 통화 칸 → 세 글자(기호·'원'은 바꿔 읽음). 못 읽으면 '' */
export function readCurrency(v: unknown): string {
  const s = cleanText(v).toUpperCase();
  if (/^(?:\$|US\$|USD\$|달러)$/.test(s)) return 'USD';
  if (/^(?:₩|\\|원|WON)$/.test(s)) return 'KRW';
  return /^[A-Z]{3}$/.test(s) ? s : '';
}

/**
 * 메일에 적힌 금액 글자 → 그 안의 숫자들과 통화(알 수 있을 때만).
 * `$1,234.56` · `US$20` · `29,000원` · `20,00 €`(쉼표 뒤 두 자리 = 소수) 를 읽음.
 */
export function readAmountText(s: string): { amounts: number[]; currency: string } {
  const amounts: number[] = [];
  for (const m of s.matchAll(/\d[\d,. ]*\d|\d/g)) {
    const raw = m[0].replace(/ /g, '');
    const eu = /^\d{1,3}(?:\.\d{3})*,\d{2}$/.test(raw);
    const n = Number(eu ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, ''));
    if (Number.isFinite(n)) amounts.push(n);
  }
  const u = s.toUpperCase();
  const krw = /₩|원|KRW/.test(u);
  // CA$·A$ 같은 다른 나라 달러는 모름으로 둠
  const usd = /USD|US\$|(?<![A-Z])\$/.test(u);
  return { amounts, currency: krw === usd ? '' : krw ? 'KRW' : 'USD' };
}

/** 영수증 번호 정리(AM9) — 앞의 'Receipt #' 같은 말·공백·# 뗌, 줄표 통일, 대문자. 글자·숫자가 4자 미만이면 번호로 안 봄('') */
export function normalizeReceiptNo(v: unknown): string {
  let s = cleanText(v).replace(/[‐‑‒–—―−]/g, '-');
  s = s.replace(/^(?:(?:receipt|invoice|order|number|no\.?|영수증|청구서|번호)[\s:#]+)+/i, '');
  s = s.replace(/[\s#]/g, '').toUpperCase();
  return s.replace(/[^\p{L}\p{N}]/gu, '').length >= 4 && [...s].length <= AI_TEXT_MAX.receiptNo ? s : '';
}

/** 메일함 칸 — `gmail` · `gmail/u/2`(계정이 여러 개면 어사이드가 번호까지 적음 — 2026-12-15 첫 시험) · `지메일`. 모르면 '' */
export function readMailbox(v: unknown): AiMailbox | '' {
  const s = cleanText(v).toLowerCase();
  if (/^(?:gmail|지메일)(?![a-z0-9])/.test(s)) return 'gmail';
  return /^(?:daum|hanmail|다음)(?![a-z0-9])/.test(s) ? 'daum' : '';
}

// ═════════════════════════ 줄 하나 정리·검사 ═════════════════════════

type RawRow = Partial<Record<keyof AiRawReceipt, unknown>>;
type RowResult = { receipt: AiReceiptClean; reasons: AiCheckReason[] } | { unreadable: AiUnreadableReason };

/**
 * 한 줄 검사(§4-2). manual = 사람이 직접 넣는 줄(금액 원문·확신도 검사를 안 함).
 * 줄 모양이 틀리면(결제일·합계·통화) unreadable, 그 밖의 이상은 reasons 에 담고 값은 남김.
 */
export function cleanReceipt(raw: RawRow, today: string, manual = false): RowResult {
  const reasons = new Set<AiCheckReason>();
  const given = (v: unknown) => v !== null && v !== undefined && !(typeof v === 'string' && cleanText(v) === '');

  const mailDate = readYmd(raw.mailDate);
  // 결제일이 아예 안 적힌 메일(OpenAI API 충전 — 2026-12-15 첫 시험)은 결제하자마자 오므로 메일 받은 날로. 이상한 글자가 적힌 것은 짐작하지 않음
  let paidOn = readYmd(raw.paidOn);
  if (!paidOn && !given(raw.paidOn) && mailDate) {
    paidOn = mailDate;
    reasons.add('paid_on_from_mail');
  }
  if (!paidOn) return { unreadable: 'bad_date' };
  if (paidOn > today) return { unreadable: 'future_date' };
  const rawTotal = readNumber(raw.total);
  const total = rawTotal === null || Number.isNaN(rawTotal) ? 0 : round2(rawTotal);
  if (!(total > 0) || total >= AMOUNT_LIMIT) return { unreadable: 'bad_total' };
  const currency = readCurrency(raw.currency);
  if (!currency) return { unreadable: 'bad_currency' };

  /** 글 칸: 정리 → 가리기 → 자르기 */
  const text = (v: unknown, max: number): string => {
    const m = maskSensitive(cleanText(v));
    if (m.masked) reasons.add('masked');
    return cutText(m.text, max);
  };
  /** 값이 있었는데 못 읽어서 비운 칸은 조용히 넘기지 않음 */
  const dropped = () => void reasons.add('field_dropped');

  if (!mailDate && given(raw.mailDate)) dropped();
  const fromDomain = fromDomainOf(raw.from);
  const subject = text(raw.subject, AI_TEXT_MAX.subject);
  const vendorText = text(raw.vendor, AI_TEXT_MAX.vendorText);
  const product = text(raw.product, AI_TEXT_MAX.product);
  const note = text(raw.note, AI_TEXT_MAX.note);

  // 번호는 가려지면 열쇠로 쓸 수 없음 → 비움('번호 없는 줄'로 처리)
  let receiptNo = '';
  if (given(raw.receiptNo)) {
    if (maskSensitive(cleanText(raw.receiptNo)).masked) reasons.add('masked');
    else if (!(receiptNo = normalizeReceiptNo(raw.receiptNo))) dropped();
  }

  const part = (v: unknown): number | null => {
    const n = readNumber(v);
    if (n === null) return null;
    if (Number.isNaN(n) || n < 0 || round2(n) >= AMOUNT_LIMIT) {
      dropped();
      return null;
    }
    return round2(n);
  };
  const subtotal = part(raw.subtotal);
  const tax = part(raw.tax);
  if ((subtotal !== null && tax !== null && Math.abs(subtotal + tax - total) > AMOUNT_EPS) || (tax !== null && tax > total)) reasons.add('tax_sum_mismatch');

  const seatsRaw = readNumber(raw.seats);
  let seats: number | null = null;
  if (seatsRaw !== null) {
    if (Number.isInteger(seatsRaw) && seatsRaw >= 0 && seatsRaw <= SEATS_MAX) seats = seatsRaw;
    else dropped();
  }

  // '•••• 1234' 처럼 숫자가 딱 4개일 때만. 더 많으면 카드 번호일 수 있어 통째로 버림
  let cardLast4 = '';
  if (given(raw.cardLast4)) {
    const digits = cleanText(raw.cardLast4).replace(/\D/g, '');
    if (digits.length === 4) cardLast4 = digits;
    else if (digits.length > 4) reasons.add('masked');
    else dropped();
  }

  const amountRaw = cleanText(raw.amountText);
  const amountText = text(raw.amountText, AI_TEXT_MAX.amountText);
  if (!manual) {
    const a = readAmountText(amountRaw);
    if (a.amounts.length === 0) reasons.add('amount_text_missing');
    else if (!a.amounts.some((n) => Math.abs(n - total) < AMOUNT_EPS) || (a.currency && a.currency !== currency)) reasons.add('amount_text_mismatch');
  }

  const confText = cleanText(raw.confidence).toLowerCase();
  const confidence: AiConfidence = confText === 'high' || confText === 'medium' || confText === 'low' ? confText : '';
  if (!manual && (confidence === 'low' || confidence === '')) reasons.add('low_confidence');

  if (mailDate && Math.abs(daysBetweenYmd(paidOn, mailDate)) > DATE_FAR_DAYS) reasons.add('date_far');
  if (currency !== 'USD' && currency !== 'KRW') reasons.add('unknown_currency');
  if (TOO_BIG[currency] !== undefined && total > TOO_BIG[currency]) reasons.add('too_big');

  const vendorKey = resolveVendorKey({ vendorText, fromDomain, product, subject });
  if (!vendorKey) reasons.add('unknown_vendor');

  const mailbox = readMailbox(raw.mailbox);
  if (!mailbox && given(raw.mailbox)) dropped();

  return {
    receipt: {
      mailbox, mailDate, fromDomain, subject, vendorKey, vendorText, product, kind: kindOf(vendorKey, product, subject), receiptNo,
      paidOn, currency, subtotal, tax, total, amountText, seats, cardLast4, confidence, note,
    },
    reasons: [...reasons],
  };
}

/** 못 읽은 줄을 사람이 찾게 하는 짧은 글(가린 뒤) */
function hintOf(raw: RawRow): string {
  const bits = [raw.vendor, raw.subject, raw.paidOn, raw.amountText].map(cleanText).filter(Boolean);
  return cutText(maskSensitive(bits.join(' · ')).text, 120);
}

function toParsedRow(raw: unknown, index: number, today: string): AiParsedRow {
  if (!isObject(raw)) return { index, receipt: null, reasons: [], unreadable: 'not_object', hint: hintOf({ subject: typeof raw === 'string' ? raw : '' }) };
  const r = cleanReceipt(raw as RawRow, today);
  return 'unreadable' in r
    ? { index, receipt: null, reasons: [], unreadable: r.unreadable, hint: hintOf(raw as RawRow) }
    : { index, receipt: r.receipt, reasons: r.reasons, unreadable: null, hint: '' };
}

// ═════════════════════════ 글에서 덩어리 찾기 ═════════════════════════

type Obj = Record<string, unknown>;
function isObject(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 여는 중괄호 자리부터 짝이 맞는 끝(글자 안 괄호는 안 셈). 안 닫히면 -1 */
function matchBrace(s: string, start: number): number {
  let depth = 0;
  let inStr = false;
  for (let i = start; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (inStr) {
      if (c === 92) i++;
      else if (c === 34) inStr = false;
    } else if (c === 34) inStr = true;
    else if (c === 123) depth++;
    else if (c === 125 && --depth === 0) return i;
  }
  return -1;
}

/** 글 안의 JSON 덩어리들(바깥 것만). 일부러 꼬아 둔 글에 오래 안 매달리게 훑는 양을 묶음 */
function jsonObjectsIn(text: string): Obj[] {
  const out: Obj[] = [];
  let budget = text.length * 4 + 2_000_000;
  for (let i = text.indexOf('{'); i >= 0 && budget > 0; i = text.indexOf('{', i + 1)) {
    const end = matchBrace(text, i);
    budget -= (end < 0 ? text.length : end + 1) - i;
    if (end < 0) continue;
    try {
      const v: unknown = JSON.parse(text.slice(i, end + 1));
      if (isObject(v)) {
        out.push(v);
        i = end;
      }
    } catch {
      // 설명 글의 중괄호 — 다음 중괄호부터 다시
    }
  }
  return out;
}

type Found = { docs: Obj[]; wrongSchema: boolean; envelope: AiEnvelope; envelopes: number; texts: string[] };

function collect(v: unknown, found: Found, depth: number): void {
  if (depth > 4) return;
  if (typeof v === 'string') {
    found.texts.push(v);
    for (const o of jsonObjectsIn(v)) collect(o, found, depth + 1);
    return;
  }
  if (!isObject(v)) return;
  if (v.schema === AI_RECEIPTS_SCHEMA) {
    found.docs.push(v);
    return;
  }
  if ('answer' in v && ('outcome' in v || 'session' in v)) {
    const session = isObject(v.session) ? v.session.id : v.session;
    found.envelopes++;
    found.envelope = {
      outcome: cutText(cleanText(v.outcome).toLowerCase(), 20),
      session: cutText(cleanText(session).replace(/[^\w.-]/g, ''), AI_TEXT_MAX.asideSession),
    };
    collect(v.answer, found, depth + 1);
    return;
  }
  if (Array.isArray(v.receipts) || (typeof v.schema === 'string' && v.schema.startsWith('ai-receipts'))) found.wrongSchema = true;
}

/** 지시문 본보기인지 — 줄마다 결제일이 'YYYY-MM-DD' 글자 그대로 */
function isTemplate(doc: Obj): boolean {
  const rows = doc.receipts;
  return Array.isArray(rows) && rows.length > 0 && rows.every((r) => isObject(r) && r.paidOn === AI_TEMPLATE_DATE);
}

// ═════════════════════════ CSV ═════════════════════════

/** CSV·TSV → 칸 표(따옴표 안 쉼표·줄바꿈·"" 지원) */
export function parseDelimited(text: string, sep: ',' | '\t'): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else q = false;
    } else if (c === '"' && cell.trim() === '') {
      cell = '';
      q = true;
    } else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (c !== '\r') cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

const CSV_REQUIRED: readonly (keyof AiRawReceipt)[] = ['vendor', 'paidOn', 'currency', 'total'];

type CsvRow = RawRow | 'csv_columns';

/** 머리줄을 찾아 줄마다 칸 이름 → 값. 머리줄이 없으면 null */
function readCsv(text: string): CsvRow[] | null {
  const lines = text.split('\n');
  const names = new Map(AI_CSV_COLUMNS.map((c) => [c.toLowerCase(), c]));
  for (let h = 0; h < lines.length; h++) {
    const line = lines[h].toLowerCase();
    if (!line.includes('paidon')) continue;
    const sep = line.includes('\t') ? '\t' : ',';
    const cols = parseDelimited(lines[h], sep)[0].map((c) => names.get(c.trim().toLowerCase()) ?? null);
    if (!CSV_REQUIRED.every((k) => cols.includes(k))) continue;
    // 뒤의 ``` 울타리부터는 표가 아님
    const rest = lines.slice(h + 1);
    const fence = rest.findIndex((l) => l.trim().startsWith('```'));
    const body = parseDelimited((fence < 0 ? rest : rest.slice(0, fence)).join('\n'), sep);
    const out: CsvRow[] = [];
    for (const cells of body) {
      if (cells.every((c) => c.trim() === '')) continue;
      if (cells.slice(cols.length).some((c) => c.trim() !== '')) {
        out.push('csv_columns');
        continue;
      }
      const r: RawRow = {};
      cols.forEach((k, i) => {
        if (k) r[k] = cells[i]?.trim() ? cells[i] : null;
      });
      out.push(r);
    }
    return out;
  }
  return null;
}

// ═════════════════════════ 전체 읽기 ═════════════════════════

const NO_ENVELOPE: AiEnvelope = { outcome: '', session: '' };

function fail(code: AiParseFailCode, envelope: AiEnvelope = NO_ENVELOPE): AiParseFail {
  return { ok: false, code, error: AI_PARSE_FAIL_TEXT[code], envelope };
}

/** 겉봉투가 있고 completed 가 아님 */
export function isIncompleteRun(envelope: AiEnvelope): boolean {
  return envelope.outcome !== '' && envelope.outcome !== 'completed';
}

function readIso(v: unknown): string | null {
  const s = cleanText(v);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return null;
  // 시간대가 없으면 한국 시각으로 읽음
  const t = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s) ? s : `${s}+09:00`);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function readPeriod(v: unknown, today: string): { from: string | null; to: string | null } {
  const p = isObject(v) ? v : {};
  const from = readYmd(p.from);
  const to = readYmd(p.to);
  if (!to || (from && from > to) || (from && from > today)) return { from: null, to: null };
  return { from, to: to > today ? today : to };
}

function countSkipped(v: unknown): AiSkipCount[] {
  const m = new Map<AiSkipReason, number>();
  for (const s of Array.isArray(v) ? v : []) {
    const t = isObject(s) ? cleanText(s.reason).toLowerCase() : '';
    const reason = (Object.hasOwn(AI_SKIP_REASON_TEXT, t) ? t : 'other') as AiSkipReason;
    m.set(reason, (m.get(reason) ?? 0) + 1);
  }
  return [...m].map(([reason, count]) => ({ reason, count }));
}

/** 글에서 찾은 덩어리(doc — CSV 면 빈 것)와 줄 원문(rawRows)까지 — 자동 길이 새 칸을 더 읽을 때 씀 */
type ReadImport = { ok: true; batch: AiParsedBatch; doc: Obj; rawRows: unknown[] } | { ok: false; fail: AiParseFail };

/**
 * 붙여 넣은 글 → 줄들. today = 한국 날짜(미래 날짜 검사용 — 서버가 kstTodayYmd() 로 줌).
 * 서버 액션은 미리보기·저장 둘 다 이 함수로 같은 글을 다시 읽을 것.
 */
export function parseAiImport(text: string, today: string): AiParseResult {
  const r = readImport(text, today);
  return r.ok ? r.batch : r.fail;
}

/** fix = 줄 원문을 검사하기 전에 고칠 것(자동 길만 — 메일함 이름을 메일함 칸으로) */
function readImport(text: string, today: string, fix: (raw: unknown) => unknown = (r) => r): ReadImport {
  const no = (code: AiParseFailCode, envelope?: AiEnvelope): ReadImport => ({ ok: false, fail: fail(code, envelope) });
  if (typeof text !== 'string' || text.trim() === '') return no('empty');
  if (text.length > AI_PASTE_MAX_BYTES || new TextEncoder().encode(text).length > AI_PASTE_MAX_BYTES) return no('too_large');
  // 화면에서 복사하면 들여쓰기가 특수 공백으로 오기도 함(JSON 이 못 읽음)
  const body = text.replace(/^\uFEFF/, '').replace(/\u00A0/g, ' ').replace(/\r\n?/g, '\n');

  const found: Found = { docs: [], wrongSchema: false, envelope: NO_ENVELOPE, envelopes: 0, texts: [] };
  collect(body, found, 0);
  const env = found.envelope;
  if (found.envelopes > 1) return no('multiple_documents', env);

  const real = found.docs.filter((d) => !isTemplate(d));
  const docs = [...new Map(real.map((d) => [JSON.stringify(d), d])).values()];
  if (docs.length > 1) return no('multiple_documents', env);

  let format: 'json' | 'csv' = 'json';
  let rawRows: unknown[];
  let doc: Obj = {};
  if (docs.length === 1) {
    doc = docs[0];
    if (!Array.isArray(doc.receipts)) return no('bad_shape', env);
    rawRows = doc.receipts;
  } else {
    const csv = found.texts.map(readCsv).find((c) => c !== null);
    if (!csv) {
      if (found.docs.length > 0) return no('prompt_pasted', env);
      if (found.texts.some((t) => t.includes(AI_RECEIPTS_SCHEMA))) return no('broken_json', env);
      if (found.wrongSchema) return no('wrong_schema', env);
      if (isIncompleteRun(env)) return no('aside_no_answer', env);
      return no('no_document', env);
    }
    format = 'csv';
    rawRows = csv;
  }
  if (rawRows.length > AI_PASTE_MAX_ROWS) return no('too_many_rows', env);

  const rows = rawRows.map((r, i): AiParsedRow =>
    r === 'csv_columns' && format === 'csv'
      ? { index: i + 1, receipt: null, reasons: [], unreadable: 'csv_columns', hint: '' }
      : toParsedRow(fix(r), i + 1, today),
  );

  const named = (Array.isArray(doc.mailboxes) ? doc.mailboxes : []).map(readMailbox);
  const skippedBoxes = (Array.isArray(doc.skipped) ? doc.skipped : []).map((s) => (isObject(s) ? readMailbox(s.mailbox) : ''));
  const seen = new Set<string>([...named, ...skippedBoxes, ...rows.map((r) => r.receipt?.mailbox ?? '')]);
  const mailboxes: AiMailbox[] = AI_MAILBOXES.filter((m) => seen.has(m));
  const period = readPeriod(doc.period, today);

  const warnings: AiParseWarning[] = [];
  if (isIncompleteRun(env)) warnings.push('outcome_not_completed');
  if (!period.to) warnings.push('no_period');
  if (mailboxes.length === 0) warnings.push('no_mailbox');

  const batch: AiParsedBatch = {
    ok: true, format, envelope: env, collectedAt: readIso(doc.collectedAt), period, mailboxes, rows,
    skipped: countSkipped(doc.skipped), warnings,
  };
  return { ok: true, batch, doc, rawRows };
}

// ═════════════════════════ 자동 받기 — 매일용 답의 새 칸(box·mailTime·run·signals) ═════════════════════════

/**
 * 메일함 이름 정리 — 정해진 이름만(번호 이름). **메일 주소째 적혀 와도 이름만 남김**: `지메일 1 (a@b)` → `지메일 1`, 주소만 있으면 ''.
 * 번호 없는 지메일·10번 넘는 것은 `새 지메일`(지시문에 번호를 더하라고 알림).
 */
export function readAutoBox(v: unknown): AiAutoBox | '' {
  const s = cleanText(v).toLowerCase();
  if (/^(?:새|new)\s*(?:지메일|gmail)/.test(s)) return AI_BOX_NEW;
  const n = /^(?:지메일|gmail)\s*#?([1-9])(?!\d)/.exec(s)?.[1];
  if (n) return AI_AUTO_BOXES.find((b) => b === `지메일 ${n}`) ?? '';
  if (/^(?:지메일|gmail)(?![a-z0-9@.])/.test(s)) return AI_BOX_NEW;
  if (/^(?:다음|daum|hanmail)(?![a-z0-9@.])/.test(s)) return AI_BOX_DAUM;
  return /^(?:chat\s*gpt|챗\s*gpt|챗지피티)(?![a-z0-9@.])/.test(s) ? AI_BOX_CHATGPT : '';
}

/** 받은 시각 → 'HH:MM'(24시간). `9:12`·`09:12:30`·`오후 3:40`·`3:40 PM` 도. 못 읽으면 null(→ 시각 모름) */
export function readMailTime(v: unknown): string | null {
  const s = cleanText(v).toUpperCase();
  const m = /^(오전|오후|AM|PM)?\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/.exec(s);
  if (!m || (m[1] && m[4])) return null;
  const half = m[1] ?? m[4] ?? '';
  let h = Number(m[2]);
  if (half && (h < 1 || h > 12)) return null;
  if (half) h = (h % 12) + (half === '오후' || half === 'PM' ? 12 : 0);
  return h > 23 || Number(m[3]) > 59 ? null : `${String(h).padStart(2, '0')}:${m[3]}`;
}

const AUTO_WHY: readonly AiAutoWhy[] = ['logged_out', 'not_finished', 'not_found'];
const SIGNALS_MAX = 50;

/** 알림 메일 — 아는 서비스·제대로 된 날짜·정해진 종류만(제목·내용 칸이 있어도 안 읽음). 같은 것은 한 번 */
function readSignals(v: unknown, today: string): AiSignal[] {
  const out = new Map<string, AiSignal>();
  for (const x of Array.isArray(v) ? v : []) {
    if (!isObject(x) || out.size >= SIGNALS_MAX) continue;
    const vendorKey = resolveVendorKey({ vendorText: cutText(cleanText(x.vendor), AI_TEXT_MAX.vendorText) });
    const date = readYmd(x.date);
    const type = cleanText(x.type).toLowerCase();
    if (!vendorKey || !date || date > today || !Object.hasOwn(AI_SIGNAL_TEXT, type)) continue;
    out.set(`${vendorKey}|${date}|${type}`, { vendorKey, date, type: type as AiSignalType });
  }
  return [...out.values()];
}

/**
 * 자동 받기(매일용 지시문)의 답 — 사람 길과 **같은 줄 검사**를 지나고, 새 칸만 더 읽음. 사람 길(parseAiImport)은 이 칸들을 모르는 채 그대로.
 * - CSV 는 받지 않음(매일용은 늘 JSON). 메일함 칸(mailbox)은 줄의 box 로 정함 — ChatGPT 화면 줄은 비움.
 * - 끝까지 못 한 답(겉봉투 outcome)이면 어느 메일함도 "다 봄"으로 안 침.
 */
export function parseAutoImport(text: string, today: string): ({ ok: true } & AiAutoParsed) | AiParseFail {
  const r = readImport(text, today, (raw) => {
    if (!isObject(raw)) return raw;
    const box = readAutoBox(raw.box);
    return box ? { ...raw, mailbox: box === AI_BOX_CHATGPT ? null : box === AI_BOX_DAUM ? 'daum' : 'gmail' } : raw;
  });
  if (!r.ok) return r.fail;
  if (r.batch.format !== 'json') return fail('no_document', r.batch.envelope);
  const rows = r.batch.rows.map((row, i): AiAutoRow => {
    const raw = r.rawRows[i];
    return { ...row, box: isObject(raw) ? readAutoBox(raw.box) : '', mailTime: isObject(raw) ? readMailTime(raw.mailTime) : null };
  });
  const run = isObject(r.doc.run) ? r.doc.run : {};
  const version = readNumber(run.promptVersion);
  const boxes = new Map<AiAutoBox, AiAutoParsed['run']['boxes'][number]>();
  for (const b of Array.isArray(run.boxes) ? run.boxes : []) {
    const box = isObject(b) ? readAutoBox(b.box) : '';
    if (!isObject(b) || !box) continue;
    // 글자 "true" 로 적어도(답 모양이 글자라) 받음
    const done = (b.done === true || cleanText(b.done).toLowerCase() === 'true') && !isIncompleteRun(r.batch.envelope);
    const listed = readNumber(b.listed);
    const why = cleanText(b.why).toLowerCase() as AiAutoWhy;
    const before = boxes.get(box);
    // 같은 이름이 두 번이면(새 지메일이 둘 등) 하나라도 못 본 것이 있으면 못 본 것
    boxes.set(box, {
      box,
      done: done && (before?.done ?? true),
      listed: (listed !== null && Number.isInteger(listed) && listed >= 0 && listed < 100_000 ? listed : 0) + (before?.listed ?? 0),
      why: done ? (before?.why ?? '') : AUTO_WHY.includes(why) ? why : 'not_finished',
    });
  }
  return {
    ok: true,
    batch: r.batch,
    rows,
    run: { promptVersion: version !== null && Number.isInteger(version) && version >= 0 && version <= 100_000 ? version : null, boxes: [...boxes.values()] },
    signals: readSignals(r.doc.signals, today),
  };
}


// ═════════════════════════ 사람이 직접 넣기·고치기(서버가 다시 검사) ═════════════════════════

export type AiFieldError = { field: AiEditField | 'receiptNo' | 'mailDate'; error: string };

/** 카드 실제 원화 — 원 단위로 맞춘 뒤 0보다 커야 함(0 이면 그 결제가 0원으로 합쳐짐 — DB 검사도 막음). 틀리면 undefined */
const readWon = (v: number | null): number | null | undefined => {
  if (v === null) return null;
  const w = Math.round(v);
  return w > 0 && w < AMOUNT_LIMIT ? w : undefined;
};

/**
 * 고치기 창 값 검사 — 바뀐 칸만 정리해 돌려줌. 사람이 적은 값이라 이상하면 저장하지 않고 이유를 말해 줌(조용히 비우지 않음).
 * 메일 주소·카드 번호·전화가 든 글 칸은 거절(가려서 저장하면 사람이 모름).
 */
export function cleanEditPatch(patch: AiEditPatch, today: string): { ok: true; patch: AiEditPatch } | { ok: false; errors: AiFieldError[] } {
  const out: AiEditPatch = {};
  const errors: AiFieldError[] = [];
  const bad = (field: AiEditField, error: string) => void errors.push({ field, error });
  const text = (field: 'product' | 'note', v: string, max: number): string => {
    const s = cleanText(v);
    if (maskSensitive(s).masked) bad(field, '메일 주소·카드 번호·전화번호는 적지 말아 주세요.');
    else if ([...s].length > max) bad(field, `${max}자까지 적을 수 있어요.`);
    return s;
  };
  const amount = (field: 'subtotal' | 'tax', v: number | null): number | null => {
    if (v !== null && !(v >= 0 && round2(v) < AMOUNT_LIMIT)) bad(field, '0 이상 숫자로 적어 주세요.');
    return v === null ? null : round2(v);
  };
  if (patch.vendorKey !== undefined) {
    if (isVendorKey(patch.vendorKey)) out.vendorKey = patch.vendorKey;
    else bad('vendorKey', '서비스를 목록에서 골라 주세요.');
  }
  if (patch.kindOverride !== undefined) {
    if (patch.kindOverride === null || ['sub', 'api', 'credit', 'infra'].includes(patch.kindOverride)) out.kindOverride = patch.kindOverride;
    else bad('kindOverride', '종류를 목록에서 골라 주세요.');
  }
  if (patch.product !== undefined) out.product = text('product', patch.product, AI_TEXT_MAX.product);
  if (patch.note !== undefined) out.note = text('note', patch.note, AI_TEXT_MAX.noteEdit);
  if (patch.paidOn !== undefined) {
    const d = readYmd(patch.paidOn);
    if (!d || d > today) bad('paidOn', '결제일을 오늘이거나 지난 날로 골라 주세요.');
    else out.paidOn = d;
  }
  if (patch.currency !== undefined) {
    const c = readCurrency(patch.currency);
    if (!c) bad('currency', '통화를 골라 주세요(USD·KRW).');
    else out.currency = c;
  }
  if (patch.subtotal !== undefined) out.subtotal = amount('subtotal', patch.subtotal);
  if (patch.tax !== undefined) out.tax = amount('tax', patch.tax);
  if (patch.total !== undefined) {
    const t = round2(patch.total);
    if (!(t > 0 && t < AMOUNT_LIMIT)) bad('total', '합계는 0보다 큰 숫자로 적어 주세요.');
    else out.total = t;
  }
  if (patch.seats !== undefined) {
    if (patch.seats !== null && !(Number.isInteger(patch.seats) && patch.seats >= 0 && patch.seats <= SEATS_MAX)) bad('seats', '좌석은 0~10000 사이 숫자로 적어 주세요.');
    else out.seats = patch.seats;
  }
  if (patch.cardLast4 !== undefined) {
    const s = cleanText(patch.cardLast4);
    if (s !== '' && !/^\d{4}$/.test(s)) bad('cardLast4', '카드는 끝 4자리 숫자만 적어 주세요.');
    else out.cardLast4 = s;
  }
  if (patch.krwActual !== undefined) {
    const w = readWon(patch.krwActual);
    if (w === undefined) bad('krwActual', '카드에 실제로 나간 원화를 숫자로 적어 주세요.');
    else out.krwActual = w;
  }
  return errors.length ? { ok: false, errors } : { ok: true, patch: out };
}

/**
 * 직접 넣기 검사 → 정리된 줄(중복 열쇠는 dedup.manualDedupKey 로). reasons 는 사람이 적은 줄이라 저장에 안 씀(state 'ok') — 화면 안내용.
 */
export function cleanManualReceipt(
  input: AiAddInput,
  today: string,
): { ok: true; receipt: AiReceiptClean; kindOverride: AiAddInput['kindOverride']; krwActual: number | null; reasons: AiCheckReason[] } | { ok: false; errors: AiFieldError[] } {
  const { mailbox, mailDate, receiptNo, confirmSameDay: _confirm, ...patch } = input;
  const p = cleanEditPatch(patch, today);
  const errors = p.ok ? [] : [...p.errors];
  const no = cleanText(receiptNo);
  if (no && (maskSensitive(no).masked || !normalizeReceiptNo(no))) errors.push({ field: 'receiptNo', error: '영수증 번호를 다시 확인해 주세요(모르면 비워 두세요).' });
  if (mailDate !== null && cleanText(mailDate) !== '' && !readYmd(mailDate)) errors.push({ field: 'mailDate', error: '메일 날짜를 다시 골라 주세요.' });
  if (errors.length || !p.ok) return { ok: false, errors };
  const v = p.patch;
  const r = cleanReceipt({ ...v, mailbox, mailDate, receiptNo: no, vendor: vendorName(input.vendorKey), note: null }, today, true);
  // 위에서 칸마다 검사했으므로 여기 오지 않음(오면 저장하지 않는 쪽)
  if ('unreadable' in r) return { ok: false, errors: [{ field: 'total', error: '값을 다시 확인해 주세요.' }] };
  const receipt: AiReceiptClean = { ...r.receipt, vendorKey: input.vendorKey, note: v.note ?? '' };
  receipt.kind = kindOf(receipt.vendorKey, receipt.product);
  return { ok: true, receipt, kindOverride: v.kindOverride ?? null, krwActual: v.krwActual ?? null, reasons: r.reasons };
}
