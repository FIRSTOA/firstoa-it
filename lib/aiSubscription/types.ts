/**
 * AI 구독 결제(메일 영수증 모으기) — 화면·서버가 같이 쓰는 타입과 한도·이름표(글). 순수(import 없음 — server-only 금지).
 * 설계 docs/tasks/2026-12-15-ai-subscription-mail.md — 맨 위 사용자 답 → AM1~AM20 → §4·§5·§6 → 부록 A.
 *
 * ── 누가 무엇을 쓰나 ──
 *   순수(개발 B): vendors.ts(서비스 사전) · importParse.ts(붙여 넣은 글 → 줄) · dedup.ts(중복 열쇠·판정·지문 재료) · prompt.ts(어사이드 지시문)
 *                · money.ts(원화 계산·금액 글) · aggregate.ts(대시보드·모은 상태)
 *   서버(개발 A): store.ts · app/ai-subscription/actions.ts — 아래 "서버 액션 입출력" 절
 *   화면(디자인실): components/aiSubscription/* — "서버 액션 입출력"·"대시보드" 절 + 이름표 상수(AI_*_TEXT·AI_*_LABEL)만 보면 됨
 *
 * 한 번 흐름: 글 → parseAiImport(text, today) → assignKeys → (서버가 DB 줄 읽기) → judgeRows → 미리보기 → 사람이 고름 → 저장.
 * 날짜는 전부 한국 날짜 'YYYY-MM-DD' 글자, 시각은 ISO 글자. 오늘은 서버가 kstTodayYmd() 로 줌(화면에서 new Date() 로 만들지 않음).
 * 예시 값은 전부 가짜(OO상사·example.com).
 */

// ═════════════════════════ 한도·정해 둔 글자 ═════════════════════════

/** 어사이드 답 모양 이름(부록 A) — 이 글자가 아니면 읽지 않음 */
export const AI_RECEIPTS_SCHEMA = 'ai-receipts/1';

/** 붙여넣기 한 번 한도(AM14) — UTF-8 바이트 */
export const AI_PASTE_MAX_BYTES = 512 * 1024;
/** 붙여넣기 한 번 한도(AM14) — 영수증 줄 수 */
export const AI_PASTE_MAX_ROWS = 500;

/** 글 칸 길이(§4-2·§5-1 — DB 칸과 같게). 글자 수(코드 포인트) 기준 */
export const AI_TEXT_MAX = {
  subject: 200,
  vendorText: 80,
  product: 120,
  receiptNo: 60,
  amountText: 40,
  fromDomain: 120,
  /** 어사이드가 적은 메모(사람이 고칠 때는 noteEdit 까지) */
  note: 200,
  noteEdit: 500,
  voidReason: 200,
  asideSession: 80,
} as const;

/**
 * 지시문에 붙이는 답 모양(prompt.ts)의 날짜 자리 글자. 어사이드가 지시문을 되풀이하거나 사람이 지시문을 잘못 붙여 넣으면
 * 이 글자가 그대로 들어오므로 importParse 가 "본보기"로 알아보고 버림(본보기 줄이 영수증으로 저장되지 않게).
 */
export const AI_TEMPLATE_DATE = 'YYYY-MM-DD';

// ═════════════════════════ 기본 낱말 ═════════════════════════

/** 메일함 — '' = 모름 */
export type AiMailbox = 'gmail' | 'daum';
export const AI_MAILBOXES: readonly AiMailbox[] = ['gmail', 'daum'];
export const AI_MAILBOX_LABEL: Record<AiMailbox, string> = { gmail: '지메일', daum: '다음메일' };

/** 종류 4가지(AM16 — firstoa-system 과 같은 글자, api 만 2026-12-16 "API·추가 사용"으로 넓힘). 이름·설명은 vendors.ts AI_KINDS */
export type AiKind = 'sub' | 'api' | 'credit' | 'infra';

/** 어사이드가 적은 자신 있는 정도. '' = 안 적음 */
export type AiConfidence = 'high' | 'medium' | 'low' | '';

/** 줄 상태(DB state) — ok 확인됨 · check 확인 필요 · void 숫자에서 뺌 */
export type AiReceiptState = 'ok' | 'check' | 'void';

/** 들어온 길 — aside 붙여넣기 · manual 사람이 직접 */
export type AiReceiptSource = 'aside' | 'manual';

// ═════════════════════════ 부록 A — 어사이드가 준 모양(검사 전) ═════════════════════════

/** 영수증 한 줄(부록 A 그대로). 모르는 값은 null. 검사 전이라 실제로는 아무 값이나 올 수 있음 → importParse 가 정리 */
export type AiRawReceipt = {
  mailbox: string | null;
  mailDate: string | null;
  /** 보낸 사람(메일 주소 또는 도메인) — 저장은 도메인만 */
  from: string | null;
  subject: string | null;
  /** 서비스 이름 글자 — vendors.ts 가 열쇠로 바꿈 */
  vendor: string | null;
  product: string | null;
  receiptNo: string | null;
  paidOn: string | null;
  currency: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  /** 메일에 보인 합계 글자 그대로(예 "$150.00") */
  amountText: string | null;
  seats: number | null;
  cardLast4: string | null;
  confidence: string | null;
  note: string | null;
};

/** CSV 머리줄 순서(부록 A — 글자 그대로, 머리줄 필수). 화면이 .xlsx 를 CSV 로 바꿀 때도 이 이름 그대로 */
export const AI_CSV_COLUMNS: readonly (keyof AiRawReceipt)[] = [
  'mailbox', 'mailDate', 'from', 'subject', 'vendor', 'product', 'receiptNo', 'paidOn', 'currency',
  'subtotal', 'tax', 'total', 'amountText', 'seats', 'cardLast4', 'confidence', 'note',
];

/** 어사이드가 "영수증 아님"으로 넘긴 이유(부록 A). 목록 밖 글자는 other */
export type AiSkipReason =
  | 'payment_failed' | 'usage_warning' | 'price_change' | 'refund' | 'upcoming_invoice' | 'not_ai' | 'unreadable' | 'other';
export const AI_SKIP_REASON_TEXT: Record<AiSkipReason, string> = {
  payment_failed: '결제 실패',
  usage_warning: '사용량 경고',
  price_change: '가격 변경 안내',
  refund: '환불',
  upcoming_invoice: '청구 예고',
  not_ai: 'AI·클라우드 결제가 아님',
  unreadable: '메일을 읽지 못함',
  other: '그 밖',
};

// ═════════════════════════ 정리된 영수증 줄 ═════════════════════════

/** importParse 가 검사·가리기를 끝낸 한 줄 — DB 에 넣을 값 그대로(글 칸은 비면 '', 숫자는 모르면 null) */
export type AiReceiptClean = {
  mailbox: AiMailbox | '';
  mailDate: string | null;
  /** 보낸 곳 도메인만(`billing@example.com` → `example.com`) */
  fromDomain: string;
  subject: string;
  /** 사전 열쇠(vendors.ts). '' = 모르는 서비스 */
  vendorKey: string;
  /** 어사이드가 적은 서비스 글자 */
  vendorText: string;
  product: string;
  /** 규칙이 정한 종류(사람이 바꾼 것은 DB 줄의 kindOverride) */
  kind: AiKind;
  /** 정리한 영수증 번호(공백·# 뗌, 대문자). 없거나 가렸으면 '' */
  receiptNo: string;
  paidOn: string;
  /** 'USD' · 'KRW' · 그 밖 세 글자(unknown_currency) */
  currency: string;
  subtotal: number | null;
  tax: number | null;
  /** 세금 포함 합계(소수 2자리) — 모든 합계의 기준 */
  total: number;
  amountText: string;
  seats: number | null;
  cardLast4: string;
  confidence: AiConfidence;
  note: string;
};

// ═════════════════════════ 검사 이유 code ═════════════════════════

/**
 * 확인 필요 이유(§4-2) — DB check_reasons 에 이 글자 그대로. 하나라도 있으면 state='check' 로 저장.
 * 앞의 11개 = 줄 검사(importParse), 그다음 4개 = 다른 줄과 견줘 본 것(dedup),
 * 마지막 3개 = 2026-12-16 자동 받기와 같이 더한 것: sender_mismatch 는 사람 미리보기에도(intake.markSenders), first_seen·medium_confidence 는 자동 받기만(autoPolicy).
 */
export const AI_CHECK_REASONS = [
  'amount_text_mismatch',
  'amount_text_missing',
  'tax_sum_mismatch',
  'paid_on_from_mail',
  'date_far',
  'too_big',
  'low_confidence',
  'unknown_vendor',
  'unknown_currency',
  'masked',
  'field_dropped',
  'possible_duplicate',
  'same_day_same_amount',
  'cross_mailbox',
  'batch_conflict',
  'sender_mismatch',
  'first_seen',
  'medium_confidence',
] as const;
export type AiCheckReason = (typeof AI_CHECK_REASONS)[number];

export const AI_CHECK_REASON_TEXT: Record<AiCheckReason, string> = {
  amount_text_mismatch: '메일에 적힌 금액과 합계가 달라요',
  amount_text_missing: '메일에 적힌 금액 글자가 없어 합계를 맞춰 보지 못했어요',
  tax_sum_mismatch: '세금을 더한 값이 합계와 달라요',
  paid_on_from_mail: '메일에 결제일이 없어 메일 받은 날을 결제일로 넣었어요',
  date_far: '결제일이 메일 날짜와 많이 떨어져 있어요',
  too_big: '금액이 너무 커요',
  low_confidence: '어사이드가 자신 없어 한 줄이에요',
  unknown_vendor: '모르는 서비스예요 — 서비스를 골라 주세요',
  unknown_currency: '달러·원이 아닌 돈이에요',
  masked: '카드 번호·메일 주소·전화 같은 글자가 있어 가렸어요',
  field_dropped: '모양이 이상해서 비운 칸이 있어요',
  possible_duplicate: '이미 있는 결제와 같은 건일 수 있어요',
  same_day_same_amount: '같은 날 같은 금액이 또 있어요',
  cross_mailbox: '두 메일함에 같은 날 같은 금액이 있어 한 건으로 봤어요 — 따로 낸 돈이면 직접 넣어 주세요',
  batch_conflict: '같은 영수증이 이 글 안에 다른 값으로 또 있어요',
  sender_mismatch: '보낸 곳이 그 서비스의 주소가 아니에요 — 진짜 영수증인지 메일에서 확인해 주세요',
  first_seen: '처음 보는 서비스·종류예요',
  medium_confidence: '어사이드가 PDF·표에서 찾아 적은 줄이에요 — 금액을 한 번 확인해 주세요',
};

/** 못 읽은 줄 이유(줄 모양 자체가 틀림 — 저장할 수 없음) */
export type AiUnreadableReason = 'not_object' | 'bad_date' | 'future_date' | 'bad_total' | 'bad_currency' | 'csv_columns';
export const AI_UNREADABLE_TEXT: Record<AiUnreadableReason, string> = {
  not_object: '줄 모양이 이상해요',
  bad_date: '결제일을 읽지 못했어요(2026-12-03 꼴이어야 해요)',
  future_date: '결제일이 오늘보다 뒤예요',
  bad_total: '합계 금액을 읽지 못했어요(0보다 큰 숫자여야 해요)',
  bad_currency: '어떤 돈(달러·원)인지 알 수 없어요',
  csv_columns: '칸 수가 머리줄과 달라요 — 쉼표가 든 글은 따옴표로 묶어 주세요',
};

// ═════════════════════════ 글 읽기(importParse) 결과 ═════════════════════════

/** 글 전체를 읽지 못한 이유 — 저장할 것이 없음 */
export type AiParseFailCode =
  | 'empty'
  | 'too_large'
  | 'too_many_rows'
  | 'no_document'
  | 'broken_json'
  | 'wrong_schema'
  | 'bad_shape'
  | 'multiple_documents'
  | 'prompt_pasted'
  | 'aside_no_answer';
export const AI_PARSE_FAIL_TEXT: Record<AiParseFailCode, string> = {
  empty: '붙여 넣은 글이 없어요.',
  too_large: '글이 너무 커요(512KB까지) — 기간을 나눠서 넣어 주세요.',
  too_many_rows: `영수증이 너무 많아요(${AI_PASTE_MAX_ROWS}줄까지) — 기간을 나눠서 넣어 주세요.`,
  no_document: '영수증 결과를 찾지 못했어요 — 어사이드가 준 답을 처음부터 끝까지 복사해 주세요.',
  broken_json: '결과가 중간에 잘렸거나 깨졌어요 — 어사이드 답을 처음부터 끝까지 다시 복사해 주세요.',
  wrong_schema: '결과 모양이 정해 둔 것과 달라요 — 화면의 지시문을 다시 복사해서 어사이드에 시켜 주세요.',
  bad_shape: '결과 안에 영수증 목록이 없어요 — 어사이드 답을 다시 복사해 주세요.',
  multiple_documents: '결과가 두 개 이상 들어 있어요 — 하나씩 나눠서 넣어 주세요.',
  prompt_pasted: '어사이드에 시키는 지시문을 붙여 넣은 것 같아요 — 어사이드가 준 답을 넣어 주세요.',
  aside_no_answer: '어사이드가 답을 끝내지 못했어요 — 기간을 줄여 다시 시켜 주세요.',
};

/** 어사이드 겉봉투(CLI `--json`)에서 읽은 것. 겉봉투가 없으면 outcome·session 둘 다 '' */
export type AiEnvelope = {
  /** completed · failed · timed_out · 그 밖 글자('' = 겉봉투 없음) */
  outcome: string;
  session: string;
};

/**
 * 글은 읽었지만 알려 줄 것
 * - outcome_not_completed: 어사이드가 끝까지 못 했는데(실패·시간 초과) 답이 일부 있음 → 빠진 영수증이 있을 수 있음
 * - no_period: 답에 기간이 없음(또는 이상함) → "어디까지 모았는지"를 올린 날로 봄
 * - no_mailbox: 어느 메일함인지 하나도 안 적힘 → "지난달 안 모음" 알림이 안 꺼짐
 */
export type AiParseWarning = 'outcome_not_completed' | 'no_period' | 'no_mailbox';
export const AI_PARSE_WARNING_TEXT: Record<AiParseWarning, string> = {
  outcome_not_completed: '어사이드가 일을 끝까지 못 했어요 — 빠진 영수증이 있을 수 있으니 같은 기간을 한 번 더 시켜 주세요.',
  no_period: '답에 기간이 없어요 — 올린 날까지 모은 것으로 봐요.',
  no_mailbox: '어느 메일함인지 적혀 있지 않아요 — "아직 안 모음" 알림이 그대로 남을 수 있어요.',
};

/** 읽은 줄 하나(중복 판정 전). receipt 가 null 이면 못 읽은 줄(unreadable 에 이유) */
export type AiParsedRow = {
  /** 글 안 몇 번째 줄인지(1부터) */
  index: number;
  receipt: AiReceiptClean | null;
  reasons: AiCheckReason[];
  unreadable: AiUnreadableReason | null;
  /** 못 읽은 줄을 사람이 찾을 수 있게 하는 짧은 글(서비스 · 제목 — 가린 뒤). 읽은 줄은 '' */
  hint: string;
};

export type AiSkipCount = { reason: AiSkipReason; count: number };

export type AiParsedBatch = {
  ok: true;
  format: 'json' | 'csv';
  envelope: AiEnvelope;
  collectedAt: string | null;
  period: { from: string | null; to: string | null };
  /** 이번에 찾아본 메일함 — 답의 mailboxes + 줄에 적힌 메일함(중복 없음) */
  mailboxes: AiMailbox[];
  rows: AiParsedRow[];
  skipped: AiSkipCount[];
  warnings: AiParseWarning[];
};
export type AiParseFail = { ok: false; code: AiParseFailCode; error: string; envelope: AiEnvelope };
export type AiParseResult = AiParsedBatch | AiParseFail;

// ═════════════════════════ 미리보기 판정 ═════════════════════════

/**
 * 줄 판정(AM11)
 * - new 새로 · same 같음(건너뜀) · changed 이미 있는데 값이 다름(사람이 고른 것만 고침) · check 새 줄인데 확인 필요 · unreadable 못 읽음
 * 이미 있는 줄(same·changed)에도 reasons 가 있을 수 있음(보여 주기용).
 */
export type AiVerdict = 'new' | 'same' | 'changed' | 'check' | 'unreadable';
export const AI_VERDICT_LABEL: Record<AiVerdict, string> = {
  new: '새로',
  same: '같음',
  changed: '바뀜',
  check: '확인 필요',
  unreadable: '못 읽음',
};

/** "바뀜" 비교 칸 — 메일 날짜·제목·보낸 곳·확신도·메모는 비교하지 않음(같은 영수증이 다른 메일함에 온 것도 같은 건) */
export const AI_COMPARED_FIELDS = ['product', 'paidOn', 'currency', 'subtotal', 'tax', 'total', 'seats', 'cardLast4'] as const;
export type AiComparedField = (typeof AI_COMPARED_FIELDS)[number];

/** 칸 이름표(바뀜 표시·고치기 창 공용) */
export const AI_FIELD_LABEL: Record<AiComparedField | 'vendorKey' | 'kindOverride' | 'krwActual' | 'note', string> = {
  vendorKey: '서비스',
  kindOverride: '종류',
  product: '상품',
  paidOn: '결제일',
  currency: '통화',
  subtotal: '세금 빼고',
  tax: '세금',
  total: '합계',
  seats: '좌석',
  cardLast4: '카드 끝 4자리',
  krwActual: '카드 실제 원화',
  note: '메모',
};

export type AiFieldChange = {
  field: AiComparedField;
  before: string | number | null;
  after: string | number | null;
  /** 사람이 화면에서 고친 칸 — 저장해도 안 바뀜(AM10) */
  locked: boolean;
};

/** "같은 건일 수 있어요" 상대 줄 — id 가 null 이면 이 글 안의 다른 줄(index) */
export type AiSimilar = {
  id: string | null;
  index: number | null;
  /** receipt_no 영수증 번호가 같음 · amount 결제일·통화·합계가 같음(한쪽에 번호가 없거나 번호 꼴이 다름) */
  by: 'receipt_no' | 'amount';
  paidOn: string;
  receiptNo: string;
  vendorKey: string;
  vendorText: string;
  currency: string;
  total: number;
};

/** 미리보기 표 한 줄 */
export type AiPreviewRow = {
  index: number;
  /** 고르기 열쇠 = 중복 열쇠(dedup_key). 못 읽은 줄은 `row:<index>`(고를 수 없음) */
  key: string;
  verdict: AiVerdict;
  reasons: AiCheckReason[];
  unreadable: AiUnreadableReason | null;
  hint: string;
  receipt: AiReceiptClean | null;
  /** changed 일 때 다른 칸들(잠긴 칸 포함) */
  changes: AiFieldChange[];
  /** 같은 열쇠로 이미 있는 줄(same·changed). state 가 void 면 "숫자에서 뺀 줄" */
  existing: {
    id: string;
    state: AiReceiptState;
    updatedAt: string;
    /** 사람이 손댄 줄(editedAt 있음) */
    reviewed: boolean;
  } | null;
  /** same 일 때 어디와 같은지 — db 이미 저장됨 · batch 이 글 안에 또 있음 */
  sameIn: 'db' | 'batch' | null;
  similar: AiSimilar[];
  /** ☑ 를 할 수 있는 줄인지(new·check·changed) */
  pickable: boolean;
  /** 처음 ☑ 상태 — 새로·확인 필요 ☑, 바뀜 ☐, 같은 건일 수 있음(possible_duplicate) ☐(두 번 세지지 않게) */
  defaultPick: boolean;
};

/** 미리보기 숫자 — 앞의 다섯은 줄 판정(합 = 줄 수), skipped = 어사이드가 영수증 아님으로 넘긴 메일 수 */
export type AiPreviewCounts = Record<AiVerdict, number> & { skipped: number };

/**
 * 묶음 기록 숫자(DB counts jsonb — 숫자만, 금액·제목 금지). 미리보기 숫자 + 저장 결과.
 * incomplete = 1 이면 어사이드가 끝까지 못 한 묶음 → 모은 상태 계산(aggregate.collectStatus)이 "모았다"로 안 셈.
 */
export type AiBatchCounts = AiPreviewCounts & { inserted: number; updated: number; incomplete: 0 | 1 };

// ═════════════════════════ DB 줄(화면에 보일 모양) ═════════════════════════

/** it_ai_receipts 한 줄 — 칸 뜻은 §5-1, 이름만 camelCase */
export type AiReceiptRow = {
  id: string;
  dedupKey: string;
  source: AiReceiptSource;
  mailbox: AiMailbox | '';
  mailDate: string | null;
  fromDomain: string;
  subject: string;
  vendorKey: string;
  vendorText: string;
  product: string;
  kind: AiKind;
  /** 사람이 바꾼 종류(있으면 우선) — 쓸 때는 vendors.ts effectiveKind(row) */
  kindOverride: AiKind | null;
  state: AiReceiptState;
  checkReasons: AiCheckReason[];
  receiptNo: string;
  paidOn: string;
  currency: string;
  subtotal: number | null;
  tax: number | null;
  total: number;
  amountText: string;
  krwActual: number | null;
  seats: number | null;
  cardLast4: string;
  confidence: AiConfidence;
  batchId: string | null;
  editedBy: string;
  editedAt: string | null;
  /** 사람이 고친 칸 이름(AiEditField 글자 그대로) — 다음 붙여넣기가 안 덮음 */
  editedFields: AiEditField[];
  voidReason: string;
  note: string;
  createdBy: string;
  createdAt: string;
  /** 동시 수정 검사용 — DB 가 준 글자 그대로 돌려보낼 것(Date 로 바꾸지 않음) */
  updatedAt: string;
};

/** 판정에 필요한 이미 있는 줄(서버가 DB 에서 이 칸만 읽음) */
export type AiExistingRow = Pick<
  AiReceiptRow,
  | 'id' | 'dedupKey' | 'source' | 'state' | 'vendorKey' | 'vendorText' | 'product' | 'receiptNo' | 'paidOn' | 'currency'
  | 'subtotal' | 'tax' | 'total' | 'seats' | 'cardLast4' | 'editedFields' | 'editedAt' | 'updatedAt'
> & {
  /** 메일 받은 날·시각 — 자동 받기만 읽음(store.lookupExisting 의 times). 시각 null = 모름(예전 줄·사람이 넣은 줄) */
  mailDate?: string | null;
  mailTime?: string | null;
};

/**
 * 판정(dedup.judgeRows)에 넘길 "이미 있는 줄" — 서버가 dedup.lookupPlan(keyed) 이 준 값으로 **세 번 다** 읽어 채움(같은 줄이 겹쳐도 됨).
 * 세 갈래로 나눈 까닭: byKey 만 읽으면 "같은 영수증인데 열쇠가 달라진 줄"(모르는 서비스로 저장한 뒤 사전에 서비스를 더함 ·
 * 한 번은 영수증 번호를 못 읽음)을 못 찾아 같은 돈이 두 번 세짐. 하나라도 읽기에 실패하면 빈 목록을 넘기지 말고 미리보기를 실패로.
 */
export type AiExistingLookup = {
  /** dedup_key in plan.keys */
  byKey: AiExistingRow[];
  /** receipt_no in plan.receiptNos */
  byReceiptNo: AiExistingRow[];
  /** paid_on between plan.paidFrom and plan.paidTo — 끝까지(1000줄 넘으면 페이지로) */
  byPaidOn: AiExistingRow[];
};

/** it_ai_import_batches 한 줄 — 올린 글 원문은 없음 */
export type AiBatchRow = {
  id: string;
  fingerprint: string;
  mailboxes: AiMailbox[];
  periodFrom: string | null;
  periodTo: string | null;
  collectedAt: string | null;
  asideSession: string;
  counts: AiBatchCounts;
  uploadedBy: string;
  uploadedAt: string;
};

/** 환율(1달러 = 몇 원). base·months = 사람이 넣은 것(it_ai_fx), days = 날짜별 환율(밖에서 읽음 — fxDaily.ts, 저장 안 함) */
export type AiFx = {
  /** 날짜 환율을 못 읽었을 때만 쓰는 값(안 넣어도 됨) */
  base: number | null;
  /** 'YYYY-MM' → 사람이 직접 정한 그 달 환율(날짜 환율보다 먼저) */
  months: Record<string, number>;
  /** 'YYYY-MM-DD'(영업일만) → 그날 환율. 빈 것 = 이번에 못 읽음 */
  days: Record<string, number>;
};
/** it_ai_fx 한 줄 — key = 'base' 또는 'YYYY-MM' */
export type AiFxRow = { key: string; rate: number; setBy: string; updatedAt: string };
/** 환율로 넣을 수 있는 범위(DB check 와 같게) */
export const AI_FX_MIN = 500;
export const AI_FX_MAX = 3000;

// ═════════════════════════ 서버 액션 입출력(app/ai-subscription/actions.ts) ═════════════════════════

/** 화면에 적는 "쓰는 분 이름" 글자 수 — 쓰는 액션마다 by 로 보냄(로그인했으면 서버가 로그인 이름을 씀) */
export const AI_BY_MAX = 20;

/** 실패 — error 는 화면에 그대로 보일 쉬운 말 */
export type AiActionFail = { ok: false; code: string; error: string };
export type AiActionResult<T extends object = Record<string, never>> = ({ ok: true } & T) | AiActionFail;

/**
 * 1) previewAiReceipts(text) — 아무것도 안 씀.
 * text = 붙여 넣은 글 또는 파일 글자(.xlsx 는 화면이 먼저 CSV 로: XLSX.utils.sheet_to_csv(ws, { dateNF: 'yyyy-mm-dd' })).
 */
export type AiPreview = {
  /** 이 글을 정리한 내용의 지문 — 저장할 때 그대로 돌려보냄 */
  fingerprint: string;
  format: 'json' | 'csv';
  envelope: AiEnvelope;
  collectedAt: string | null;
  period: { from: string | null; to: string | null };
  mailboxes: AiMailbox[];
  counts: AiPreviewCounts;
  rows: AiPreviewRow[];
  skipped: AiSkipCount[];
  warnings: AiParseWarning[];
  /** 같은 지문의 묶음이 이미 있으면 "이미 올린 묶음이에요 — 날짜 이름" */
  alreadyUploaded: { at: string; by: string } | null;
};
export type AiPreviewResult = AiActionResult<{ preview: AiPreview }>;

/**
 * 2) saveAiReceipts(input) — 서버가 같은 글을 다시 읽어 지문이 같을 때만 저장(다르면 code 'stale' "미리보기를 다시 해 주세요").
 * picks 가 비어도 부를 수 있음 — 새 영수증이 0건인 달도 "모았음" 묶음 기록을 남겨야 "지난달 아직 안 모음" 알림이 꺼짐.
 */
export type AiSavePick = {
  /** AiPreviewRow.key */
  key: string;
  /** changed 줄이면 AiPreviewRow.existing.updatedAt 그대로, 새 줄이면 null */
  expectedUpdatedAt: string | null;
};
export type AiSaveInput = { text: string; picks: AiSavePick[]; fingerprint: string; by?: string };
export type AiSaveResult = AiActionResult<{
  batchId: string;
  /** 새로 넣음 */
  inserted: number;
  /** 바뀜 줄을 고침 */
  updated: number;
  /** 사람이 안 고른 줄 + 같음 */
  skipped: number;
  /** 고른 새 줄인데 그 사이 다른 사람이 먼저 넣음 */
  alreadyThere: number;
  /** 고른 바뀜 줄인데 그 사이 다른 사람이 고쳐서 안 건드림 */
  conflicted: number;
}>;

/** 3) listAiReceipts(input) — 기간 안 줄 전부(1000줄 넘어도 끝까지) + 환율 + 오늘(한국). 대시보드도 이 결과로 화면이 계산 */
export type AiListInput = {
  /** 결제일 이상(포함). null = 처음부터. 대시보드는 24개월쯤(1년에 한 번 내는 서비스의 다음 결제 예상) */
  from: string | null;
  /** 결제일 이하(포함). null = 끝까지 */
  to: string | null;
};
export type AiListResult = AiActionResult<{
  rows: AiReceiptRow[];
  fx: AiFx;
  fxRows: AiFxRow[];
  today: string;
}>;

/** 고치기 창에서 바꿀 수 있는 칸 — 중복 열쇠(dedup_key)는 고쳐도 그대로 둠(같은 글을 다시 올리면 같은 줄을 찾게) */
export type AiEditField =
  | 'vendorKey' | 'kindOverride' | 'product' | 'paidOn' | 'currency' | 'subtotal' | 'tax' | 'total' | 'seats' | 'cardLast4' | 'krwActual' | 'note';
export type AiEditPatch = Partial<{
  vendorKey: string;
  kindOverride: AiKind | null;
  product: string;
  paidOn: string;
  currency: string;
  subtotal: number | null;
  tax: number | null;
  total: number;
  seats: number | null;
  cardLast4: string;
  krwActual: number | null;
  note: string;
}>;

/** 4) updateAiReceipt — 바뀐 칸만. 저장하면 state 'ok'(아무 칸도 안 바꾸고 저장 = "확인했어요") */
export type AiUpdateInput = { id: string; expectedUpdatedAt: string; patch: AiEditPatch; by?: string };
/** 5) voidAiReceipt — 숫자에서 빼기(지우지 않음) */
export type AiVoidInput = { id: string; expectedUpdatedAt: string; reason: string; by?: string };
/** 6) restoreAiReceipt — 되살리기(checkReasons 가 남아 있으면 check, 아니면 ok) */
export type AiRestoreInput = { id: string; expectedUpdatedAt: string; by?: string };
/** 4·5·6·7 결과 — 바뀐 그 줄. 실패 code: conflict(다른 사람이 먼저 고침) · not_found · invalid · duplicate(7 — 같은 영수증 번호가 이미 있음) · same_day(7 — AiAddInput.confirmSameDay) */
export type AiRowResult = AiActionResult<{ row: AiReceiptRow }>;

/** 숫자에서 빼는 이유 칩 */
export const AI_VOID_REASONS: readonly string[] = ['영수증이 아님', '같은 결제가 두 번', '회사 결제가 아님', '환불받음', '그 밖'];

/** 7) addAiReceipt — 어사이드가 놓친 영수증 하나(source 'manual'). 서버가 importParse.cleanManualReceipt 로 다시 검사 */
export type AiAddInput = {
  mailbox: AiMailbox | '';
  mailDate: string | null;
  vendorKey: string;
  product: string;
  kindOverride: AiKind | null;
  receiptNo: string;
  paidOn: string;
  currency: string;
  subtotal: number | null;
  tax: number | null;
  total: number;
  seats: number | null;
  cardLast4: string;
  krwActual: number | null;
  note: string;
  /**
   * 번호 없는 영수증인데 같은 날 같은 금액이 이미 있으면 처음엔 code 'same_day' 로 거절 → 사람이 "따로 낸 돈이 맞아요"를 누르면
   * true 로 다시 부름(같은 영수증 번호면 true 여도 'duplicate').
   */
  confirmSameDay: boolean;
  by?: string;
};

/** 8) setAiFx — 환율 넣기(rate null = 그 달 환율 지우기, 기본 환율은 못 지움) */
export type AiSetFxInput = { key: 'base' | string; rate: number | null; by?: string };
export type AiSetFxResult = AiActionResult<{ fx: AiFx; fxRows: AiFxRow[] }>;

/** 9) listAiImportBatches — 올린 묶음 최근 것부터 */
export type AiBatchListResult = AiActionResult<{ batches: AiBatchRow[]; today: string }>;

// ═════════════════════════ 대시보드(aggregate.ts 결과) ═════════════════════════

/** 원화를 무엇으로 구했나 — actual 카드 실제 원화 · krw 원래 원화 · month 직접 정한 그 달 환율 · day 결제일 환율 · base 기본 환율 · none 못 구함 */
export type AiWonBasis = 'actual' | 'krw' | 'month' | 'day' | 'base' | 'none';
export type AiWon = {
  /** 원(반올림). null = 환율이 없거나 달러·원이 아닌 돈 → **0 으로 세지 말 것** */
  won: number | null;
  basis: AiWonBasis;
  rate: number | null;
  /** basis 'day' 일 때 실제로 쓴 환율의 날짜(주말·휴일 결제는 앞 영업일) */
  rateOn: string | null;
  /** 환율로 어림잡은 값인지(화면 "약") */
  estimated: boolean;
};

/** 집계에 필요한 칸만(AiReceiptRow 를 그대로 넘겨도 됨) */
export type AiSumRow = Pick<
  AiReceiptRow,
  'vendorKey' | 'vendorText' | 'kind' | 'kindOverride' | 'state' | 'paidOn' | 'currency' | 'total' | 'krwActual' | 'seats' | 'cardLast4'
>;

/** 합계 한 덩어리. 뺀 줄(void)은 안 들어감, 확인 필요 줄은 들어감 */
export type AiSum = {
  /** 줄 수 */
  count: number;
  /** 원화 합 — **원화를 구한 줄만**. noWonCount 가 0 이 아니면 "n건 빠짐"을 같이 보여 줄 것 */
  won: number;
  /** 환율로 어림잡은 줄이 섞임(화면 "추정 포함") */
  estimated: boolean;
  /** 달러로 낸 것의 달러 합 */
  usd: number;
  /** 원화를 못 구해 won 에 안 들어간 줄 수(환율 없음·모르는 통화) */
  noWonCount: number;
  /** 그중 확인 필요 줄 수 */
  checkCount: number;
};

/** 지난달 대비 — unknown = 원화를 못 구한 줄이 있어 견줄 수 없음, new = 지난달 0, gone = 이번 달 0, none = 둘 다 0 */
export type AiDelta = { dir: 'up' | 'down' | 'flat' | 'new' | 'gone' | 'none' | 'unknown'; wonDiff: number; pct: number | null };

/** 다음 결제 예상 — 결제한 날이 이틀 이상 있을 때만, 주기가 한 달·일 년 꼴일 때만 날짜를 줌(그 밖은 짐작하지 않음) */
export type AiNextPayment = {
  cycle: 'monthly' | 'yearly' | 'irregular' | 'unknown';
  /** null = 알 수 없음(이력 부족·불규칙·멈춘 것 같음) */
  nextOn: string | null;
  /** 예상일이 지났으면 지난 날 수, 아니면 0 */
  overdueDays: number;
  /** 예상일이 한 주기 넘게 지남 — 해지했거나 모으기를 빠뜨린 것 같음 */
  stopped: boolean;
};

/** 서비스별 표 한 줄 — 같은 서비스라도 종류(구독/API)가 다르면 따로(firstoa-system 과 같음) */
export type AiServiceSummary = {
  /** `서비스열쇠|종류`(모르는 서비스는 `?글자|종류`) — React key·색 고르기용 */
  key: string;
  vendorKey: string;
  name: string;
  kind: AiKind;
  thisMonth: AiSum;
  lastMonth: AiSum;
  delta: AiDelta;
  /** 고른 기간 합계 */
  period: AiSum;
  /** 좌석 — 좌석이 적힌 가장 최근 달의 가장 큰 값(달 중간에 1명만 더한 영수증이 전체를 가리지 않게). null = 모름 */
  seats: number | null;
  lastPaidOn: string;
  next: AiNextPayment;
  /** 카드 끝 4자리(최근 것부터, 중복 없음) */
  cards: string[];
  /** 석 달 내리 있었는데 없음 — this_month 이번 달 아직 · last_month 지난달도 없음 */
  missing: 'this_month' | 'last_month' | null;
};

export type AiMonthSummary = {
  month: string;
  sum: AiSum;
  /** 서비스별 쌓기 — AiServiceSummary.key 와 같은 열쇠, 큰 것부터 */
  parts: { key: string; name: string; kind: AiKind; won: number; noWonCount: number }[];
};

/** 기간 칩 */
export type AiPeriodKey = 'this' | 'last' | '3' | '6' | '12';
export const AI_PERIOD_LABEL: Record<AiPeriodKey, string> = {
  this: '이번 달',
  last: '지난달',
  '3': '최근 3개월',
  '6': '최근 6개월',
  '12': '최근 12개월',
};

export type AiDashboard = {
  today: string;
  /** 이번 달·지난달 'YYYY-MM' */
  month: string;
  lastMonth: string;
  thisMonthSum: AiSum;
  lastMonthSum: AiSum;
  delta: AiDelta;
  period: { key: AiPeriodKey; from: string; to: string; sum: AiSum };
  /** 넘겨받은 줄 전체의 확인 필요 수(기간과 상관없음) */
  checkCount: number;
  /** 넘겨받은 줄 전체에서 원화를 못 구한 줄 수(뺀 줄 빼고) — 0 이 아니면 "환율을 못 찾았어요" */
  noWonCount: number;
  services: AiServiceSummary[];
  /** 최근 12개월(오래된 달부터, 없는 달도 0 으로) */
  months: AiMonthSummary[];
};

/** 메일함마다 모은 상태(대시보드 맨 위 줄·홈 카드) */
export type AiCollectStatus = {
  mailbox: AiMailbox;
  /** 이 날까지 모음(null = 한 번도 안 모음). 답에 적힌 기간 끝이 올린 날보다 뒤면 올린 날로 봄 */
  collectedTo: string | null;
  lastUploadedAt: string | null;
  lastUploadedBy: string;
  /** 지난달 'YYYY-MM' 을 말일까지 모았는지 */
  lastMonth: string;
  lastMonthDone: boolean;
  /** 알림을 띄울 때 — 이번 달 5일이 지났는데 지난달을 아직 안 모음 */
  overdue: boolean;
};
