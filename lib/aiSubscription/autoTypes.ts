/**
 * AI 구독 결제 — 매일 자동 받기의 타입과 이름표(글). 순수(server-only 금지 — 화면이 같이 씀).
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §3·§4·§6(53번)·§7.
 *   글 읽기 importParse.parseAutoImport → 사본 autoCopies.ts → 판정 dedup.judgeRows → 규칙 autoPolicy.ts → 저장 autoRun.ts(server-only) → 액션 app/ai-subscription/autoActions.ts
 *   무엇을 읽을지 autoPeriod.ts · 알림 autoHealth.ts · 표 autoStore.ts(server-only) · 홈 한 줄 autoStatus.ts(server-only)
 * 메일함은 **번호 이름만**(지메일 1 · 다음메일) — 메일 주소는 어디에도 담지 않음.
 */
import type { AiAutoMode } from './autoConfig';
import type { AiSignal } from './outlookTypes';
import type { AiReportMode, AiWatchMode } from './watchConfig';
import { AI_CHECK_REASON_TEXT } from './types';
import type { AiActionResult, AiCheckReason, AiMailbox, AiParsedBatch, AiParsedRow, AiReceiptClean } from './types';

// ═════════════════════════ 메일함 ═════════════════════════

export const AI_BOX_DAUM = '다음메일';
export const AI_BOX_CHATGPT = 'ChatGPT 결제 화면';
/** 지시문에 번호가 없는 지메일 계정이 로그인돼 있음 — 아는 메일함으로 안 침(번호를 더해 달라고 알림만) */
export const AI_BOX_NEW = '새 지메일';

export type AiAutoBox = `지메일 ${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}` | typeof AI_BOX_DAUM | typeof AI_BOX_CHATGPT | typeof AI_BOX_NEW;
/** 화면 순서(DB 검사 it_ai_auto_boxes_box_values 와 같은 글자) */
export const AI_AUTO_BOXES: readonly AiAutoBox[] = [
  '지메일 1', '지메일 2', '지메일 3', '지메일 4', '지메일 5', '지메일 6', '지메일 7', '지메일 8', '지메일 9', AI_BOX_DAUM, AI_BOX_CHATGPT, AI_BOX_NEW,
];

/** 왜 못 봤나 — not_reported = 있던 메일함이 답에 아예 없음(서버가 붙임). '' = 다 봄 */
export type AiAutoWhy = 'logged_out' | 'not_finished' | 'not_found' | 'not_reported' | '';
export const AI_AUTO_WHY_TEXT: Record<AiAutoWhy, string> = {
  logged_out: '로그인이 풀렸어요',
  not_finished: '끝까지 못 봤어요',
  not_found: '그 메일함을 못 찾았어요',
  not_reported: '이번에 안 봤어요',
  '': '',
};

/** 날짜 기간(둘 다 포함) */
export type AiAutoPeriod = { from: string; to: string };

/** 실행 기록의 메일함 한 칸(DB boxes 그대로). periods = 그 실행이 읽기로 한 기간(모르면 빈 목록 — 읽은 날로 안 침) */
export type AiAutoRunBox = { box: AiAutoBox; done: boolean; listed: number | null; why: AiAutoWhy; periods: AiAutoPeriod[] };

// ═════════════════════════ 글 읽기 결과 ═════════════════════════

export type AiAutoRow = AiParsedRow & {
  box: AiAutoBox | '';
  /** 메일 받은 시각 'HH:MM'. null = 모름 */
  mailTime: string | null;
};
export type AiAutoParsed = {
  /** 사람 길과 같은 모양(지문·건너뜀 수 재료) */
  batch: AiParsedBatch;
  rows: AiAutoRow[];
  run: { promptVersion: number | null; boxes: { box: AiAutoBox; done: boolean; listed: number; why: AiAutoWhy }[] };
  signals: AiSignal[];
};

// ═════════════════════════ 남겨 둠 ═════════════════════════

/** 남겨 둔 까닭 — 앞은 자동 받기만의 것, 나머지는 확인 필요 이유(AiCheckReason)와 같은 글자 */
export const AI_HOLD_ONLY_TEXT = {
  changed: '이미 있는 영수증인데 금액·날짜가 달라요',
  time_differs: '이미 있는 결제와 같은 날 같은 금액인데 메일 받은 시각이 달라요 — 따로 낸 돈인지 봐 주세요',
  twin_unclear: '같은 날 같은 금액이 또 있는데 같은 메일인지 따로 낸 돈인지 모르겠어요',
  amount_jump: '이 서비스의 최근 최고 금액보다 세 배 넘게 커요',
  chatgpt_page: 'ChatGPT 결제 화면 줄인데 지난번과 달라요(상품 이름·통화·금액)',
  run_too_many: '한 번에 새 영수증이 너무 많이 왔어요 — 이번 것을 통째로 남겨 뒀어요',
  run_over_last_month: '이번에 온 새 영수증 합계가 지난달 전체보다 커요 — 이번 것을 통째로 남겨 뒀어요',
} as const;
export type AiHoldReason = keyof typeof AI_HOLD_ONLY_TEXT | AiCheckReason;
/** 화면용 — 모르는 code 는 '그 밖의 까닭' */
export const AI_HOLD_REASON_TEXT: Record<AiHoldReason, string> = { ...AI_CHECK_REASON_TEXT, ...AI_HOLD_ONLY_TEXT };

/** 남겨 둠 한 줄의 영수증(DB receipt 그대로) — 정리된 값 + 어느 메일함·받은 시각 */
export type AiHoldReceipt = AiReceiptClean & { box: AiAutoBox | ''; mailTime: string | null };

export type AiAutoHold = {
  id: string;
  /** new 새 영수증 · changed 이미 있는 줄과 값이 다름([넣기] = 그 줄을 이 값으로 고침) */
  kind: 'new' | 'changed';
  receipt: AiHoldReceipt;
  reasons: AiHoldReason[];
  /** changed — 지금 저장돼 있는 값(못 찾으면 null) */
  current: { paidOn: string; currency: string; total: number } | null;
  /** [넣기]를 누른 뒤 저장하다 멈춘 줄 — 다시 [넣기]를 누르면 이어서 함 */
  stuck: boolean;
  createdAt: string;
  /** 동시 수정 검사용 — 글자 그대로 돌려보낼 것 */
  updatedAt: string;
};

// ═════════════════════════ 실행 기록 ═════════════════════════

export type AiAutoRunStatus = 'running' | 'saved' | 'held_all' | 'failed';

/**
 * 실행 기록 숫자(DB counts — 숫자만). 시험이면 "켰다면 이랬을" 숫자.
 * rows = copies(사본) + same + new + check + hold + held_before + unreadable.
 */
export type AiAutoCounts = {
  rows: number;
  /** 여러 메일함에 온 같은 메일 */
  copies: number;
  /** 바로 저장 */
  new: number;
  /** 저장 + 확인 필요 */
  check: number;
  same: number;
  /** same 중 상품 글·좌석·세금만 달라 그냥 넘긴 것 */
  minor: number;
  /** 이번에 남겨 둠 */
  hold: number;
  /** 전에 이미 남겨 뒀거나 버린 줄이 또 온 것 */
  held_before: number;
  unreadable: number;
  signals: number;
  /** 다달이 오던 결제가 예정일+5일이 지나도 안 보이는 서비스 수 */
  overdue: number;
  /**
   * 최근 5일 안에 저장돼 있는데 이번 답에는 없는 영수증 수(그 종류의 메일함을 전부 다 봤을 때만 셈) — 시험 합격 기준 "빠진 것 0건"을 보는 숫자.
   */
  unseen: number;
  /** 실제로 들어간 줄(시험이면 0) */
  inserted: number;
  /** 남겨 둠 표에 새로 생긴 줄(시험이면 0) */
  hold_added: number;
  /** 남겨 둠에 못 적은 줄(0 이 아니면 화면이 알림) */
  hold_lost: number;
};
export const AI_AUTO_COUNT_KEYS = [
  'rows', 'copies', 'new', 'check', 'same', 'minor', 'hold', 'held_before', 'unreadable', 'signals', 'overdue', 'unseen', 'inserted', 'hold_added', 'hold_lost',
] as const satisfies readonly (keyof AiAutoCounts)[];

export type AiAutoRun = {
  id: string;
  /** 한국 날짜 */
  day: string;
  createdAt: string;
  mode: 'test' | 'on';
  status: AiAutoRunStatus;
  /** 아는 메일함을 전부 다 보고 끝까지 함 = "오늘 모음" */
  complete: boolean;
  promptVersion: number | null;
  boxes: AiAutoRunBox[];
  /** 못 본 곳 수 */
  missed: number;
  counts: AiAutoCounts;
  /** 남겨 둠 까닭별 개수(많은 것부터) */
  holdReasons: { reason: AiHoldReason; count: number }[];
  code: string;
  batchId: string | null;
};

// ═════════════════════════ 액션 입출력(app/ai-subscription/autoActions.ts) ═════════════════════════

/**
 * 1) getAutoIntake() — 전용 화면(/ai-subscription/auto)용. **코드가 만든 글자·날짜만**(AU5 — 별명·제목·상품 이름 없음). 화면도 이 값만 그릴 것.
 * mode 'off' 또는 표가 없으면 ok:true 인 채 mode 'off' 로 옴 → 화면은 "꺼져 있음" 한 줄.
 */
export type AiAutoIntake = {
  mode: AiAutoMode;
  today: string;
  promptVersion: number;
  /** 저장할 때 submitAutoReceipts 에 그대로 돌려보낼 글자(어느 표를 보고 읽었는지) */
  plan: string;
  /** 읽을 곳과 기간 — recent 늘 읽는 최근 5일 · late 밀린 날(없으면 null) */
  boxes: { box: AiAutoBox; recent: AiAutoPeriod; late: AiAutoPeriod | null }[];
  /** "표에 없는 메일함" 줄의 기간 */
  otherPeriod: AiAutoPeriod;
  /** 더 찾아볼 서비스 — 이름은 vendors.ts 의 정해진 글자 */
  extra: { name: string; from: string; to: string }[];
};
export type AiAutoIntakeResult = AiActionResult<{ intake: AiAutoIntake }>;

/**
 * 2) submitAutoReceipts({ text, plan }) — 화면은 `결과: ` 뒤에 성공이면 line, 실패면 error 를 글자 그대로.
 * 성공 글은 늘 "끝" 으로 시작(지시문이 이것으로 성공을 앎), 실패 글은 "실패 —" 또는 "꺼져 있음".
 */
export type AiAutoSubmitInput = { text: string; plan?: string };
export type AiAutoSubmitResult = AiActionResult<{ line: string; mode: 'test' | 'on'; complete: boolean; missed: number; counts: AiAutoCounts }>;

/** 메일함 한 칸(대시보드 자동 받기 줄) */
export type AiAutoBoxView = {
  box: AiAutoBox;
  /** 사람이 붙인 별명('' = 없음) — **전용 화면에는 보이지 말 것** */
  alias: string;
  /** [이제 안 봄] */
  retired: boolean;
  /** 마지막으로 끝난 실행에서: true 다 봄 · false 못 봄 · null 아직 실행이 없음 */
  done: boolean | null;
  why: AiAutoWhy;
  /** 이 날까지 빈 날 없이 읽음(null = 60일 안에 이어서 읽은 날이 없음) */
  readTo: string | null;
  /** 다음 실행이 메울 밀린 날(없으면 null) */
  late: AiAutoPeriod | null;
  /** 마지막으로 다 본 날 뒤로 지난 영업일 수(3 넘으면 빨강). null = 다 본 적 없음 */
  daysMissed: number | null;
  /** 별명·[이제 안 봄] 저장 때 그대로 돌려보낼 글자('' = 아직 줄이 없음) */
  updatedAt: string;
};

export type AiAutoTone = 'good' | 'warn' | 'bad' | 'muted';
/** 알림 한 줄(급한 것부터). code 는 React key */
export type AiAutoAlert = { code: string; tone: 'warn' | 'bad'; text: string };

/** 3) getAutoStatus() — 대시보드 맨 위 줄 + 남겨 둠 목록 + 최근 실행(시험 결과 보기) */
export type AiAutoStatus = {
  mode: AiAutoMode;
  /** 표가 아직 없음(순서표 53번 전) — 나머지 칸은 비어 있음 */
  noTable: boolean;
  today: string;
  promptVersion: number;
  /** 홈과 같은 한 줄 */
  tone: AiAutoTone;
  line: string;
  alerts: AiAutoAlert[];
  lastRun: AiAutoRun | null;
  /** 최근 14번(새것부터, lastRun 포함) */
  runs: AiAutoRun[];
  boxes: AiAutoBoxView[];
  /** 아직 안 정한 남겨 둠(새것부터, 200개까지) · openHolds = 전체 수 */
  holds: AiAutoHold[];
  openHolds: number;
  /** 안 보이는 다달이 결제 — name 은 정해진 글자 */
  overdue: { name: string; on: string }[];
  /**
   * 멈춤 카톡 알림 줄 두 개(autoWatch.watchView) — **로그인 대시보드 전용**(전용 화면·그 액션 답에는 싣지 않음 — C9).
   * null = 못 읽음(화면은 줄을 숨김). 설계 docs/tasks/2026-12-30-ai-auto-stop-kakao.md D11.
   */
  watch: AiWatchView | null;
  /** 어사이드가 마지막으로 넣을 때의 IT 웹앱 로그인 끝 시각(ISO) — null = 모름 */
  sessionUntil: string | null;
  /**
   * 새 결제 카톡 보고 한 줄(reportKakao.reportView) — **로그인 대시보드 전용**(전용 화면·그 액션 답에는 싣지 않음 — R21).
   * null = 못 읽음(화면은 줄을 숨김). 설계 docs/tasks/2026-12-30-ai-new-payment-kakao.md N12.
   */
  report: AiReportView | null;
};
export type AiAutoStatusResult = AiActionResult<{ status: AiAutoStatus }>;

// ═════════════════════════ 멈춤 카톡 알림(점검) ═════════════════════════

/** 대시보드 한 줄(글·색) */
export type AiWatchLine = { tone: AiAutoTone; text: string };
/** 대시보드 자동 받기 상자의 두 줄 + [확인함] — 글은 autoWatch.watchView 한 곳에서 */
export type AiWatchView = {
  mode: AiWatchMode;
  /** 점검 기록 표가 아직 없음(순서표 74번 전) */
  noTable: boolean;
  /** "카톡 멈춤 알림: 오늘 10:40 점검 — 이상 없음 / 보냄 / 갔는지 모름" */
  kakao: AiWatchLine;
  /** "어사이드 로그인: 1월 6일(수) 새벽 4시까지" — null = 숨김 */
  login: AiWatchLine | null;
  /** 시험이면 보냈을 글 · 켜졌으면 보낸 글('' = 없음). 메일 주소·금액·제목 없는 글(서버가 만든 것) */
  message: string;
  /** 갔는지 모름일 때만 — [확인함]에 그대로 돌려보낼 값 */
  confirm: { day: string; updatedAt: string } | null;
};

/** 6) confirmAiWatchKakao — 카톡이 '갔는지 모름'일 때 사람이 카톡방을 보고 누름(outbox 안 부름). expectedUpdatedAt = AiWatchView.confirm.updatedAt 그대로 */
export type AiWatchConfirmInput = { day: string; expectedUpdatedAt: string; by?: string };
export type AiWatchConfirmResult = AiActionResult<{ day: string }>;

// ═════════════════════════ 새 결제 카톡 보고 ═════════════════════════

/** 대시보드 자동 받기 상자의 한 줄 + [확인함] — 글은 reportKakao.reportView 한 곳에서 */
export type AiReportView = {
  mode: AiReportMode;
  /** 보고 기록 표가 아직 없음(순서표 75번 전) */
  noTable: boolean;
  /** "새 결제 카톡 보고(시험 — 카톡 안 감): 오늘 10:40 — 2건 …" */
  line: AiWatchLine;
  /** 시험이면 보냈을 글 · 켜졌으면 보낸 글('' = 없음). 서버가 DB 값으로 만든 글(메일 주소·제목·카드·번호·메모 없음) */
  message: string;
  /** 갔는지 모름일 때만 — [확인함]에 그대로 돌려보낼 값 */
  confirm: { day: string; updatedAt: string } | null;
};

/** 7) confirmAiReportKakao — 새 결제 보고 카톡이 '갔는지 모름'일 때 사람이 카톡방을 보고 누름(outbox 안 부름). expectedUpdatedAt = AiReportView.confirm.updatedAt 그대로 */
export type AiReportConfirmInput = { day: string; expectedUpdatedAt: string; by?: string };
export type AiReportConfirmResult = AiActionResult<{ day: string }>;

/** 4) decideAutoHolds — 남겨 둠 [넣기](add)/[버리기](drop), 한 번에 100개까지. 한 줄이 실패해도 나머지는 함 */
export type AiHoldDecideInput = { items: { id: string; expectedUpdatedAt: string }[]; action: 'add' | 'drop'; by?: string };
export type AiHoldDecideRow = { id: string; ok: boolean; code: string; error: string };
export type AiHoldDecideResult = AiActionResult<{ done: number; results: AiHoldDecideRow[] }>;
export const AI_HOLD_DECIDE_MAX = 100;

/** 5) saveAutoBox — 별명 바꾸기(alias) 또는 [이제 안 봄]/되돌리기(retired). 둘 중 준 것만. expectedUpdatedAt 은 AiAutoBoxView.updatedAt 그대로 */
export type AiAutoBoxInput = { box: AiAutoBox; alias?: string; retired?: boolean; expectedUpdatedAt: string };
export type AiAutoBoxResult = AiActionResult<{ alias: string; retired: boolean; updatedAt: string }>;
export const AI_BOX_ALIAS_MAX = 20;

/** 홈 카드(autoStatus.loadAutoSummary) */
export type AiAutoSummary = { mode: AiAutoMode; lastRunAt: string | null; tone: AiAutoTone; line: string; openHolds: number };

/** 지메일·다음메일 어느 쪽인지('' = ChatGPT 화면) */
export function mailboxOfBox(box: AiAutoBox): AiMailbox | '' {
  return box === AI_BOX_CHATGPT ? '' : box === AI_BOX_DAUM ? 'daum' : 'gmail';
}
