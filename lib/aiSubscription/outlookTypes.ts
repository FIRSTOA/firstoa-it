/**
 * AI 구독 결제 — 예상(이번 달·다음 달)과 설명 글의 타입. 순수(server-only 금지 — 화면이 같은 타입을 씀).
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §5 · §6(54번 = it_ai_outlooks) · §7-1.
 *   계산 forecast.ts → 맞춰 보기 forecastBacktest.ts → 글 outlookText.ts → 저장 outlookStore.ts → 하루 한 번 outlookRun.ts → 액션 app/ai-subscription/outlookActions.ts
 * 돈은 전부 원(정수), 날짜는 한국 날짜 'YYYY-MM-DD', 달은 'YYYY-MM'.
 */
import type { AiActionResult, AiFx, AiKind, AiReceiptRow, AiSumRow } from './types';

// ═════════════════════════ 예상(forecast.ts) ═════════════════════════

/** 예상에 필요한 칸만 — 화면이 가진 AiReceiptRow 를 그대로 넘겨도 됨 */
export type AiForecastRow = AiSumRow & Pick<AiReceiptRow, 'product' | 'mailbox'>;

/** 결제가 아닌 알림 메일(자동 받기가 남긴 것 — it_ai_auto_runs.signals). 예상 숫자는 안 바꾸고 설명에만 씀 */
export type AiSignalType = 'usage_warning' | 'limit_reached' | 'upcoming_invoice' | 'payment_failed' | 'price_change' | 'refund';
export const AI_SIGNAL_TEXT: Record<AiSignalType, string> = {
  usage_warning: '사용량 경고',
  limit_reached: '한도 도달',
  upcoming_invoice: '청구 예고',
  payment_failed: '결제 실패',
  price_change: '가격 변경 안내',
  refund: '환불',
};
export type AiSignal = { vendorKey: string; date: string; type: AiSignalType };
/** 같은 서비스·종류끼리 센 것(같은 날 것은 한 번) */
export type AiSignalCount = { vendorKey: string; name: string; type: AiSignalType; count: number; lastOn: string };

export type AiForecastInput = {
  /** 24개월 전 달부터 읽은 줄(useAiSubscription 의 rows). 뺀 줄(void)이 섞여 있어도 됨 */
  rows: readonly AiForecastRow[];
  fx: AiFx;
  /** 서버가 준 한국 오늘 */
  today: string;
  /**
   * 이 날까지 모은 자료(forecast.dataThroughOf(batches, today)). 안 주거나 null 이면 오늘까지.
   * 며칠 안 모은 동안 "그동안 돈을 안 썼다"고 보고 예상이 조용히 내려가거나 멀쩡한 구독이 "안 왔어요"로 뜨는 것을 막음.
   */
  dataThrough?: string | null;
  signals?: readonly AiSignal[];
};

export type AiDirection = 'up' | 'same' | 'down';

/**
 * 아직 안 온 정해진 결제의 상태 — 셋 다 예상에 **들어간** 것
 * - due 올 예정(예정일 + 5일까지) · unconfirmed 결제 화면에서 확인 전(메일이 안 오는 ChatGPT 구독료 — 예정일이 지남)
 * - missing 안 왔어요(예정일 + 15일까지, 지지난달에도 있던 것). 그 뒤는 끊은 것으로 보고 목록·예상에서 뺌
 */
export type AiExpectedStatus = 'due' | 'unconfirmed' | 'missing';
export const AI_EXPECTED_STATUS_TEXT: Record<AiExpectedStatus, string> = {
  due: '올 예정',
  unconfirmed: '결제 화면에서 확인 전',
  missing: '아직 안 왔어요',
};
export type AiExpectedPayment = {
  /** React key(같은 서비스가 둘일 수 있음) */
  id: string;
  /** `서비스|종류` — AiServiceSummary.key 와 같음 */
  key: string;
  vendorKey: string;
  kind: AiKind;
  /** 화면 이름 — `Anthropic (Claude) 구독` */
  label: string;
  /** 예정일 */
  on: string;
  status: AiExpectedStatus;
  /** 예정일에서 지난 날 수(안 지났으면 0). 자료를 모은 날 기준 */
  lateDays: number;
  /** 1년에 한 번 내는 것 */
  yearly: boolean;
  /** 예상 원화(가장 최근 환율). null = 원화를 몰라 예상에서 빠짐(noWonCount 에 셈) */
  won: number | null;
  currency: string;
  total: number;
};

/**
 * 왜 달라졌나 — usage 쓴 만큼 내는 돈(API·충전) · plan 구독·인프라 금액/건수 · new 처음 나온 서비스 · gone 이번 달엔 없음
 * · yearly 1년에 한 번 내는 결제(이번 달 또는 지난달에 있음)
 */
export type AiReasonCause = 'usage' | 'plan' | 'new' | 'gone' | 'yearly';
export type AiForecastReason = {
  /** `서비스|종류` */
  key: string;
  vendorKey: string;
  kind: AiKind;
  /** `OpenAI (ChatGPT) API` */
  label: string;
  /** 이번 달 예상(이 서비스 몫) */
  forecast: number;
  prev: number;
  /** forecast − prev */
  diff: number;
  cause: AiReasonCause;
};

export type AiForecast = {
  today: string;
  month: string;
  /** 이 날까지 모은 자료로 셈(보통 오늘) — 오늘보다 이르면 화면에 "○일까지 모은 자료예요" */
  dataThrough: string;
  /** 예상을 낼 수 없음 — no_rows 결제가 없음 · no_fx 환율을 못 읽어 달러 결제의 원화를 모름. 이때 숫자를 보여 주지 말 것 */
  blocked: 'no_rows' | 'no_fx' | null;
  /** 이번 달 — 늘 paid ≤ low ≤ mid ≤ high */
  paid: number;
  low: number;
  mid: number;
  high: number;
  /** mid = paid + expectedWon + restWon */
  expectedWon: number;
  /** 남은 날의 충전(쓴 만큼 내는 돈) 어림 */
  restWon: number;
  lastMonth: string;
  /** 지난달 실제 */
  prevActual: number;
  /** 지난달 결제가 하나라도 있는지 — false 면 견주지 않음(direction 은 'same') */
  hasPrev: boolean;
  /** mid − prevActual */
  diff: number;
  direction: AiDirection;
  /** 서비스별 차이 큰 순 3개까지 */
  reasons: AiForecastReason[];
  /** 아직 안 온 정해진 결제 — 예정일 순 */
  expected: AiExpectedPayment[];
  nextMonth: string;
  nextLow: number;
  nextMid: number;
  nextHigh: number;
  /** 지난 달로 맞춰 본 달이 3달 미만이라 범위를 ±25% 로 둠 — "자료가 적어요" */
  few: boolean;
  nextFew: boolean;
  /** 원화를 몰라 뺀 건수(이번 달·지난달 결제 + 아직 안 온 결제) */
  noWonCount: number;
  signals: AiSignalCount[];
};

// ═════════════════════════ 지난 달로 맞춰 보기(forecastBacktest.ts) ═════════════════════════

export type AiBacktestPoint = {
  /** 이 날짜로 되돌림(5·10·15·20·25) */
  day: number;
  low: number;
  mid: number;
  high: number;
  /** |mid − 실제| ÷ 실제(0.08 = 8%) */
  miss: number;
  inRange: boolean;
};
export type AiBacktestMonth = {
  month: string;
  actual: number;
  /** 그 앞달 실제("지난달 그대로"라고 봤을 때의 값) */
  prevActual: number;
  /** |prevActual − actual| ÷ actual */
  prevMiss: number;
  points: AiBacktestPoint[];
  /** 25일에 본 다음 달(그 다음 달이 아직 안 끝났으면 null) */
  next: { mid: number; actual: number; miss: number; prevMiss: number } | null;
};
export type AiBacktest = {
  /** 되돌려 본 날짜들 */
  days: number[];
  /** 채점한 달 — 오래된 것부터 */
  months: AiBacktestMonth[];
  /** 날짜별 요약 — miss 는 가운데 값 */
  byDay: { day: number; miss: number; inRangeRate: number }[];
  /** "지난달 그대로"의 빗나감 가운데 값 */
  prevMiss: number | null;
  /** 25일에 본 다음 달 — 우리 식과 "이번 달 그대로"의 가운데 값 */
  next: { count: number; miss: number; prevMiss: number } | null;
  /** 모든 점 중 범위 안에 든 비율 */
  inRangeRate: number | null;
  /** 합격선(§5-2) — null = 채점할 달이 3달 미만이라 아직 모름 */
  pass: { ok: boolean; day10Better: boolean; rangeOk: boolean } | null;
};

// ═════════════════════════ 설명 글(outlookText.ts) ═════════════════════════

export type AiLean = 'more' | 'same' | 'less';
export const AI_LEAN_TEXT: Record<AiLean, string> = {
  more: '더 나올 것 같아요',
  same: '예상과 비슷할 것 같아요',
  less: '덜 나올 것 같아요',
};

/** 값을 다 끼워 넣은 글(DB text 칸 그대로) */
export type AiOutlookText = {
  headline: string;
  /** 0~3줄 */
  why: string[];
  /** 다음 달 한 줄 */
  next: string;
  /** AI 의견의 이유(틀 문장이면 '') — 화면: `AI 의견: ${AI_LEAN_TEXT[lean]} — ${leanWhy}` */
  leanWhy: string;
};

/** AI 에 준 사실 목록(DB facts 칸 — 8KB 안). 서비스는 사전 이름만, 영수증 번호·제목·상품·사람 이름 없음 */
export type AiOutlookFacts = {
  v: 1;
  day: string;
  month: string;
  dataThrough: string;
  daysLeft: number;
  direction: AiDirection;
  nextDirection: AiDirection;
  few: boolean;
  /** 자리표시 이름 → 끼워 넣을 글(`mid` → `약 123만 원`) */
  values: Record<string, string>;
  services: { ph: string; vendorKey: string; kind: AiKind; dir: 'up' | 'down'; cause: AiReasonCause }[];
  due: { ph: string; vendorKey: string; status: AiExpectedStatus; yearly: boolean }[];
  signals: { vendorKey: string; type: AiSignalType; count: number; lastOn: string }[];
  /** 지난번(오늘 전) 저장된 예상 — 없으면 null */
  before: { day: string; dir: AiDirection } | null;
};

/** AI 글을 버린 이유 code(로그·DB 아님 — 로그에만) */
export type AiOutlookReject =
  | 'bad_json'
  | 'bad_shape'
  | 'too_long'
  | 'bad_char'
  | 'number'
  | 'amount_word'
  | 'unknown_placeholder'
  | 'other_service'
  | 'direction'
  | 'line_direction';

// ═════════════════════════ 저장된 하루 한 줄(it_ai_outlooks) ═════════════════════════

export type AiOutlookRow = {
  /** 한국 날짜(하루 한 줄) */
  day: string;
  month: string;
  paid: number;
  low: number;
  mid: number;
  high: number;
  /** null = 견줄 지난달 자료가 없음(0 원이 아님) */
  prevActual: number | null;
  nextLow: number | null;
  nextMid: number | null;
  nextHigh: number | null;
  /** null = 견줄 지난달이 없음 */
  direction: AiDirection | null;
  text: AiOutlookText;
  /** ai = AI 가 쓴 글 · rule = 틀 문장 */
  textSource: 'ai' | 'rule';
  lean: AiLean | null;
  /** 그날 AI 를 부른 횟수(AI_OUTLOOK_MAX_TRIES 까지 — AI 를 안 부르고 만든 틀 문장은 안 셈) */
  tries: number;
  createdAt: string;
  /** 글을 만든 시각 — "10시 기준이에요" */
  updatedAt: string;
};

/** "이번 달 움직임" 한 칸 */
export type AiOutlookMove = Pick<AiOutlookRow, 'day' | 'month' | 'paid' | 'low' | 'mid' | 'high' | 'prevActual' | 'direction' | 'nextMid'>;

// ───────── 액션 입출력(app/ai-subscription/outlookActions.ts) ─────────

/**
 * loadAiOutlook() — 저장된 최신 글 + 최근 31일 움직임. 실패 code: no_table(순서표 54번 전 — 숫자만 보여 줄 것) · denied · error
 */
export type AiOutlookLoadResult = AiActionResult<{
  today: string;
  /** 오늘 줄, 없으면 가장 최근 줄(latest.day 로 구별). 한 번도 없으면 null */
  latest: AiOutlookRow | null;
  /** 오래된 날부터 */
  moves: AiOutlookMove[];
  /** 오늘 [다시 쓰기]를 더 누를 수 있는지 */
  canRewrite: boolean;
}>;

/**
 * rewriteAiOutlook() — [다시 쓰기]. AI 답을 기다리므로 최대 40초 남짓(그동안 이 화면의 다른 저장은 줄 서서 기다림).
 * 실패 code: limit(오늘 다 씀) · busy(다른 창에서 만드는 중) · blocked(결제·환율이 없어 예상을 못 냄) · no_table · denied · error
 */
export type AiOutlookRewriteResult = AiActionResult<{
  row: AiOutlookRow;
  /** 이번에 AI 글을 새로 못 씀 — row 는 틀 문장이거나 앞서 쓴 AI 글 그대로(row.textSource 로 구별) */
  fellBack: boolean;
}>;

/** 홈 카드용(outlookStore.loadOutlookSummary) */
export type AiOutlookSummary = {
  day: string;
  mid: number;
  /** null = 견줄 지난달이 없음 */
  direction: AiDirection | null;
  headline: string;
  /** 25일부터만, 그 전엔 null */
  nextMid: number | null;
};
