/**
 * 들어올 예정(회수) 기기 — 계산 한 곳 (설계 docs/tasks/2026-12-10-incoming-forecast.md IN1~IN24 · §4 — 맨 위 사용자 답 Q1~Q3 추천안).
 * 순수(import 는 타입·순수 파일만 — assetWhat·confirmLines·serialKey·specView·stockRules·requestCode·receivingDetail·forecast). 화면·서버·영업웹 창구 공용.
 *
 * 쓰는 곳
 *   - IT 재고 상자: 화면이 가진 IT재고 items + getIncomingForecastData() 의 IncomingData + 출고 예정 ForecastData
 *       → buildIncoming() → mergeIncoming(buildStockForecast(...), incoming) → StockForecastWithIncoming(출고 칸은 글자까지 그대로, 칸만 더함)
 *   - 영업웹 창구(lib/stockExport): 같은 buildIncoming·mergeIncoming(숫자가 상자와 같아야) — 업체명·자산번호는 build.ts 가 안 옮김
 *   - 확인서 목록 회수 요약: 서버 returnDeviceLoad.loadReturnDeviceSummaries → summarizeReturnDevices → ReturnSummary(자산번호 없음)
 *   - 확인서 상세 회수할 기기: 서버 returnDeviceLoad.loadReturnDevices → buildReturnDeviceViews → ReturnDeviceView[]
 *
 * 셈 규칙(§4, 위에서부터 첫 해당)
 *   확인서: 철수·교체만 · 영업에서 지움/③ 취소/날짜 < 오늘−30 은 안 봄 → ③ 보류·날짜 없음·직송/상대방이 회수·고장 교체는 목록만(안 셈)
 *   줄: 반출 보고(시험 아님) 가장 늦은 보고의 안 들어옴 `다음에 회수` → nextTime / 그 밖 이유 → 안 셈 / 안 들어옴에 없음 → 들어옴(안 셈)
 *       들어옴인데 지금 임대중: 비고에 반출일 이후(같은 날 포함) 출고 토막 있음 → `다시 나감 — 정상`, 없으면 `재고 넣기 확인` 경고(둘 다 안 셈)
 *       보고 없음: 날짜 ≥ 오늘 → dated · 오늘−14 ≤ 날짜 < 오늘 → late(늦음) · 더 지남 → 안 봄
 *   기기: IT재고 지금 값(시트 추가 읽기 0) — 자산번호 → (못 찾으면) S/N 정확히 같은 기기 딱 1대.
 *       지금 상태 `임대중`일 때만 셈 · 비고에 확인서 날짜−7일 이후 회수 토막 → 안 셈 · 출고 확인서 칸에 배정 → 안 셈 · 같은 기기 두 장 → 빠른 날짜 한 번.
 *       자산번호·S/N 둘 다 없음 또는 S/N 여러 대 → 셈 · 구분 모름(모니터는 모델 글 인치 → 같은 모델 IT재고 대표 인치로 정해지면 그 줄).
 *       IT재고에 없는 번호 → 안 셈(목록) · 그 품목 탭 못 읽음 → 그 품목 0 + unreadable(빈 재고를 없음으로 안 봄).
 *   구분 = IT재고 값 bucketOf(category, whatOf(asset)) — 상자 구분 줄·재고 현황판과 같은 글자.
 * 비고(history) 원문은 판정에만 씀 — 결과 타입에 비고 칸 없음(IN21).
 * 예문·시험엔 실제 업체·자산번호를 쓰지 말 것(OO상사·A0001).
 */
import { bucketOf, monitorKindOf, whatOf } from '@/lib/inventory/assetWhat';
import { inchLabel as inchLabelOfText, modelKey } from '@/lib/receivingDetail';
import type { Asset } from '@/lib/types';
import { findLineByKey } from '@/lib/withdrawal/confirmLines';
import type { ProgressReport } from '@/lib/withdrawal/returnProgress';
import { sameSerialExact } from '@/lib/withdrawal/serialKey';
import { simpleSpecOf } from '@/lib/withdrawal/specView';
import { reshippedAfterRecovery } from '@/lib/withdrawal/stockRules';
import type { ConfirmLine, MissingReason, WithdrawalCategory } from '@/lib/withdrawal/types';
import { codeKey, FORECAST_CATEGORIES } from './forecast';
import { inchLabel, inchOf } from './requestCode';
import type { ForecastCategory, ForecastCategoryTotal, ForecastData, ForecastRow, StockForecast } from './types';

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 타입 — 화면(디자인실·developer 2)·영업웹 창구가 이것만 보고 만듦
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════

// ── ① 서버가 읽어 보내는 자료(getIncomingForecastData → IncomingData) ─────────────────────────────

/** 확인서 IT 줄 하나(데스크탑·노트북·모니터) — 서버가 ① 원문을 parseReturnConfirmRow 로 읽은 것(반출 보고와 같은 줄·같은 lineKey) */
export type IncomingLine = {
  lineKey: string;
  /** 영업 품목으로 정한 품목(confirmCategoryOf) */
  category: ForecastCategory;
  /** 영업 품목 이름 */
  item: string;
  model: string;
  maker: string;
  /** 영업이 적은 자산번호(대문자, '' = 없음) */
  assetId: string;
  /** 영업이 적은 S/N('' = 없음) */
  serial: string;
};

/** 확인서의 반출 보고 상태(시험 아닌 보고 — 가장 늦게 저장된 보고 기준, IN4) */
export type IncomingReport = {
  reportId: string;
  /** 회수일 'YYYY-MM-DD' */
  reportDate: string;
  /** 이 확인서가 든 보고 수 */
  reports: number;
  /** 그 보고의 안 들어옴 줄(lineKey 는 그 보고에 적힌 열쇠 — findLineByKey 로 지금 줄에 맞춤). 그 밖 IT 줄 = 들어옴 */
  missing: { lineKey: string; reason: MissingReason }[];
};

/** 철수·교체 확인서 한 장(연락처·주소·임대료·비고 없음) */
export type IncomingConfirm = {
  id: string;
  docNo: string;
  company: string;
  type: '철수' | '교체';
  /** 철수·교체 날짜 'YYYY-MM-DD'(null = 없음) */
  date: string | null;
  /** 영업 판(목록이 "ver 오름"을 볼 때) */
  ver: number;
  /** ③ 처리여부('' = 줄 없음) */
  status: string;
  /** 영업에서 지움 */
  salesDeleted: boolean;
  /** 직송(isDirectShip) */
  direct: boolean;
  /** 상대방(위탁사)이 감 — 교체 = readDeliveryHints, 철수 = salesDeliveryHints + whoGoes(h,'') (IN3) */
  notOurs: boolean;
  /** 교체이고 사유에 '기기고장'(수리대기로 들어옴 — IN3) */
  brokenSwap: boolean;
  /** IT 줄만(데스크탑·노트북·모니터) */
  lines: IncomingLine[];
  /** 반출 보고(시험 아님) — null = 보고 없음(또는 보고를 못 읽음 → IncomingData.reportsFailed) */
  report: IncomingReport | null;
};

/** getIncomingForecastData() 결과 — 쓰기 0·시트 0 */
export type IncomingData = {
  /** 오늘(한국) 'YYYY-MM-DD' */
  today: string;
  /** 다음 영업일(lib/businessDay) */
  nextBusinessDay: string;
  /** 철수·교체 확인서(날짜 ≥ 오늘−30 또는 날짜 없음·처음 받은 지 30일 안, 영업에서 안 지움, ③ 취소 아님, IT 줄 있음) */
  confirms: IncomingConfirm[];
  /** 반출 보고를 못 읽음 → IT재고 상태만으로 셈(주황 띠 — 고객 보관·분실도 섞였을 수 있음) */
  reportsFailed: boolean;
  /** 반출 보고 블록 C 칸 없음 → 보고 없음으로 봄 */
  reportsColumnsMissing: boolean;
  /** 위탁·직송 칸을 못 읽음 → 상대방이 회수하는 건도 섞였을 수 있음 */
  modesFailed: boolean;
};

// ── ② IT 재고 상자(buildIncoming → mergeIncoming) ─────────────────────────────

/** 언제 들어오나 — dated = 날짜가 오늘 이후 · late = 날짜 지났는데(14일 안) 반출 보고 없음 · nextTime = 반출 보고에 '다음에 회수' */
export type IncomingWhen = 'dated' | 'late' | 'nextTime';
/** dated 의 날짜 띠(목록 꼬리표에만) — 오늘 / 다음 영업일까지 / 그 뒤 */
export type IncomingBand = 'today' | 'next' | 'later';

/** 꼬리표 글자 — dated 는 '' (날짜를 보여 줌) */
export const INCOMING_WHEN_LABEL: Record<IncomingWhen, string> = { dated: '', late: '늦음', nextTime: '다음에 회수' };

/** 확인서 한 건 요약 — 화면이 salesConfirmHref(id) 로 상세에 감 */
export type IncomingConfirmBrief = {
  id: string;
  docNo: string;
  company: string;
  /** 철수·교체 날짜(null = 없음) */
  deliveryDate: string | null;
  type: '철수' | '교체';
};

/** 구분 줄·품목 카드 안 "어느 확인서 몇 대" — 누르면 나오는 확인서 목록(날짜·`늦음`·`다음에 회수`) */
export type IncomingConfirmRef = IncomingConfirmBrief & {
  count: number;
  when: IncomingWhen;
  /** dated 일 때만 띠, 그 밖 null */
  band: IncomingBand | null;
};

/** 구분 줄 하나의 들어올 예정 */
export type IncomingRow = {
  category: ForecastCategory;
  /** 구분(bucketOf — 상자 구분 줄과 같은 글자. 모니터 = 화면크기) */
  code: string;
  count: number;
  confirms: IncomingConfirmRef[];
};

/** 품목 카드 하나의 들어올 예정 */
export type IncomingCategoryTotal = {
  category: ForecastCategory;
  /** 셈 합 = 구분 앎(rows 합) + 구분 모름 */
  count: number;
  /** 그중 구분 모름(자산번호·S/N 없음·S/N 여러 대 — 구분 줄엔 안 넣음) */
  unknown: number;
  /** 구분 모름이 나온 확인서 */
  unknownConfirms: IncomingConfirmRef[];
  /** 이 품목 탭을 못 읽음 → 숫자 0(Y8) */
  unreadable?: true;
};

/** 들어올 예정에 안 넣은 것(이유별) — 화면 "숫자에 안 넣은 것" 접기의 `들어올 예정에 안 넣은 것` 절 */
export type IncomingExcluded = {
  /** 문장(숫자 없이) */
  label: string;
  count: number;
  unit: '건' | '대';
  /** 자세히(자산번호·업체·위치 등 짧은 글, 최대 30줄 — 비고 원문 없음) */
  details?: string[];
  confirms?: IncomingConfirmBrief[];
};

/** 주황 띠 문구 */
export type IncomingWarning = { key: 'reports' | 'reportColumns' | 'modes'; text: string };

/** buildIncoming 결과 */
export type IncomingForecast = {
  /** 데스크탑·노트북·모니터 순서 */
  categories: IncomingCategoryTotal[];
  /** 구분 줄(품목 순서, 그 안은 많은 순) */
  rows: IncomingRow[];
  excluded: IncomingExcluded[];
  /** 숫자에 넣은 확인서(날짜 순) */
  confirms: IncomingConfirmRef[];
  warnings: IncomingWarning[];
};

/** 구분 줄 + 들어올 예정 */
export type ForecastRowWithIncoming = ForecastRow & {
  /** 이 구분 들어올 예정 */
  incoming: number;
  /** 들어오면 = free + incoming */
  afterIncoming: number;
  incomingRefs: IncomingConfirmRef[];
  /** 들어옴만 있는 구분(내부재고·출고 0 — mergeIncoming 이 더한 줄). 화면 "예정 없는 구분" 조건에 incoming > 0 도 넣을 것(IN13) */
  incomingOnly: boolean;
};

/** 품목 카드 + 들어올 예정 */
export type ForecastCategoryWithIncoming = ForecastCategoryTotal & {
  /** 들어올 예정(구분 모름 포함) */
  incoming: number;
  /** 그중 구분 모름 */
  incomingUnknown: number;
  /** 들어오면 = free + incoming */
  afterIncoming: number;
  incomingUnknownRefs: IncomingConfirmRef[];
};

/** mergeIncoming 결과 — StockForecast 의 칸은 글자까지 그대로, categories·rows 에 칸만 더하고 아래 넷을 더함 */
export type StockForecastWithIncoming = Omit<StockForecast, 'categories' | 'rows'> & {
  categories: ForecastCategoryWithIncoming[];
  rows: ForecastRowWithIncoming[];
  /** 들어올 예정을 읽음(false = 못 읽음·아직 — 띠 "들어올 예정을 못 읽었어요", 숫자는 전부 0) */
  incomingReady: boolean;
  incomingConfirms: IncomingConfirmRef[];
  incomingExcluded: IncomingExcluded[];
  incomingWarnings: IncomingWarning[];
};

// ── ③ 확인서 목록 '품목 · 사양' 칸 회수 요약(loadReturnDeviceSummaries — 자산번호 없음) ─────────────────────────────

/** known = 구분 앎 · unknown = 번호 없음(구분 모름) · none = IT재고에 없음 · unread = 시트 못 읽음 */
export type ReturnSummaryState = 'known' | 'unknown' | 'none' | 'unread';

export type ReturnSummaryGroup = {
  category: WithdrawalCategory;
  /** known = 구분('I5고사데'·'24인치') · unknown = '데스크탑 구분 모름' · none = '데스크탑 재고에 없음' · unread = '데스크탑 사양 못 읽음' */
  label: string;
  count: number;
  state: ReturnSummaryState;
};

export type ReturnSummary = {
  confirmId: string;
  /** 영업 판(화면이 ver 오름을 볼 때) */
  ver: number;
  type: '철수' | '교체';
  /** IT 줄 수 */
  itCount: number;
  /** 품목별 대수(데스크탑·노트북·모니터 순) */
  categories: { category: WithdrawalCategory; count: number }[];
  /** 품목 → 구분별 대수(품목 순, 그 안 많은 순) */
  groups: ReturnSummaryGroup[];
  /** ok = 다 읽음 · partial = 일부 기기 사양 못 읽음 · failed = 시트를 전혀 못 읽음 → "사양 못 읽음 🔄" */
  sheet: 'ok' | 'partial' | 'failed';
  /** '회수 데스크탑 2 · 모니터 1' ('' = IT 줄 없음) */
  head: string;
  /** 'I5고사데 1 · I7고사데 1 · 24인치 1' — 못 읽은 기기는 빼고('' 가능) */
  detail: string;
};

// ── ④ 확인서 상세 '회수할 기기'(loadReturnDevices) ─────────────────────────────

/** IT재고 지금 값 */
export type ReturnDeviceStock =
  | {
      state: 'found';
      /** 어떻게 찾았나 — 자산번호 / S/N 정확히 같은 기기 1대 */
      by: 'assetId' | 'serial';
      /** IT재고 자산번호(S/N 으로 찾았으면 영업 번호와 다를 수 있음) */
      assetId: string;
      /** IT재고 품목(탭) */
      category: string;
      /** 지금 상태(parseLocationStatus_ — '임대중'·'상품화준비중'·'상품화완료'·'수리중' 등) */
      status: string;
      /** 지금 위치(임대중이면 '임대중') */
      location: string;
      /** 지금 임대중 */
      rented: boolean;
      /** IN7 — 확인서 날짜−7일 이후 회수 토막이 비고에 있음(그 날짜 'yy.mm.dd', '' = 없음). 비고 원문은 안 보냄 */
      recoveredOn: string;
    }
  /** 자산번호·S/N 둘 다 없음 또는 S/N 여러 대 — 구분 모름(모니터 인치 짐작이 있으면 ReturnDeviceView.code) */
  | { state: 'noNumber'; serialMany: boolean }
  /** IT재고에 없음(위탁사 장비·번호 오타일 수 있음) */
  | { state: 'none' }
  /** 시트를 못 읽어 모름 — "사양 못 읽음 · 🔄"(재고에 없음 아님) */
  | { state: 'unread' };

/** 반출 보고 상태(시험 보고 뺌) */
export type ReturnDeviceReturn =
  /** 들어옴(그 기기가 처음 들어온 보고) — '들어옴 12/3' */
  | { state: 'in'; reportId: string; reportDate: string }
  /** 미회수 — 가장 늦은 보고의 안 들어옴 줄 */
  | { state: 'missing'; reason: MissingReason; text: string; reportId: string; reportDate: string }
  /** 반출 보고 없음 — '아직' */
  | { state: 'none' }
  /** 반출 보고를 못 읽음 */
  | { state: 'unknown' };

/** 상세 한 줄 — 품목·모델·자산번호·S/N·구분·사양·IT재고 상태·반출 상태 */
export type ReturnDeviceView = {
  lineKey: string;
  /** 영업 품목으로 정한 품목 */
  category: WithdrawalCategory;
  item: string;
  model: string;
  maker: string;
  /** 영업이 적은 번호 */
  assetId: string;
  serial: string;
  /** 구분(IT재고 bucketOf, 모니터 = 화면크기 · 번호 없는 모니터는 인치 짐작) — '' = 모름 */
  code: string;
  /** IT재고 사양(PC라벨, 모니터는 인치+모델 — simpleSpecOf) — '' = 모름 */
  spec: string;
  stock: ReturnDeviceStock;
  ret: ReturnDeviceReturn;
};

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 규칙 숫자
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** C1·IN5 — 이보다 오래된 날짜의 확인서는 안 봄(nextTime 도 이 안) */
export const INCOMING_WINDOW_DAYS = 30;
/** IN5 late — 날짜 지났는데 반출 보고 없는 기기를 이 날수 안만 셈 */
export const INCOMING_LATE_DAYS = 14;
/** IN7 — 회수 토막이 확인서 날짜 − 이 날수 이후면 "회수 기록 있음" */
export const INCOMING_RECOVERY_LOOKBACK_DAYS = 7;
/** 교체 사유에 이 낱말이 있으면 고장 교체(IN3) */
const BROKEN_SWAP_RE = /기기\s*고장/;
const RENTED = '임대중';
const DETAILS_MAX = 30;

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 작은 도우미
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════

const isCat = (c: string): c is ForecastCategory => (FORECAST_CATEGORIES as readonly string[]).includes(c);
const idKey = (id: string): string => String(id ?? '').trim().toUpperCase();
const isYmd = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' → 'yy.mm.dd'('' = 모양 다름) — withdrawal/stockRules.shortYmd 와 같은 결과 */
function shortYmd(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? '').trim());
  return m ? `${m[1].slice(2)}.${m[2]}.${m[3]}` : '';
}

/** 교체 사유 글에 '기기고장'(띄어 써도) — 서버가 brokenSwap 을 정할 때 씀 */
export function isBrokenSwapReason(...reasons: unknown[]): boolean {
  return reasons.some((r) => typeof r === 'string' && BROKEN_SWAP_RE.test(r));
}

/** 비고 토막 맨 앞 날짜 — withdrawal/stockRules.ts SEG_DATE_RE 사본(같이 고칠 것) */
const SEG_DATE_RE = /^(\d{2}\.\d{2}\.\d{2})(?:\s|$)/;

/**
 * IN7 — 비고를 '/' 로 나눈 토막 중 'yy.mm.dd … 회수' 꼴(맨 앞 날짜 · '회수'로 끝남 — stockRules.reshippedAfterRecovery 와 같은 토막 읽기)의
 * 날짜가 sinceYmd('YYYY-MM-DD') 이상인 것 중 가장 늦은 날짜('yy.mm.dd'), 없으면 ''.
 */
export function recoveryAfter(history: string, sinceYmd: string): string {
  const since = shortYmd(sinceYmd);
  if (!since) return '';
  let latest = '';
  for (const raw of String(history ?? '').split('/')) {
    const seg = raw.trim();
    if (!seg || !/회수$/.test(seg)) continue;
    const d = SEG_DATE_RE.exec(seg)?.[1];
    if (d && d >= since && d > latest) latest = d;
  }
  return latest;
}

/**
 * 반출 보고로 '들어옴'인 줄인데 지금 임대중 — 비고에 **반출일(회수일) 이후** 출고 토막(회수로 안 끝나는 `yy.mm.dd …`)이 있으면
 * 그 날짜('yy.mm.dd'), 없으면 ''(2026-12-29 사용자 "반출 날짜와 출고 날짜 비교해서 출고된 날짜가 반출보다 이후면 … 제외").
 * 규칙·정규식은 **withdrawal/stockRules.reshippedAfterRecovery 를 그대로 씀**(사본 금지). 그 함수는 꼬리(stockTail) 글자에서 맨 앞
 * 'yy.mm.dd' 만 읽는데 꼬리 = `yy.mm.dd 업체명 회수`(회수일 = 이 reportDate)라 **날짜만 넘겨도 같은 판정** — 즉 반출 ③ 재고 넣기의
 * judgeStockRow 가 `skipped + reshipped` 로 일부러 건너뛴 기기와 글자까지 같은 기준.
 * **같은 날도 '이후'로 봄**(회수한 날 바로 다시 나가는 일이 있고, 우리 코드가 일부러 건너뛴 기기에 경고가 뜨면 안 됨 — stockRules 의 `d >= rec` 그대로).
 * sinceYmd 가 'YYYY-MM-DD' 꼴이 아니면(반출일 모름) '' — 부르는 쪽이 예전처럼 경고를 그대로 둠.
 */
function outboundAfter(history: string, sinceYmd: string): string {
  const since = shortYmd(sinceYmd);
  return since ? reshippedAfterRecovery(history, since) : '';
}

const byDate = (a: { deliveryDate: string | null; company: string; id: string }, b: { deliveryDate: string | null; company: string; id: string }) =>
  (a.deliveryDate ?? '9999-99-99').localeCompare(b.deliveryDate ?? '9999-99-99') || a.company.localeCompare(b.company) || a.id.localeCompare(b.id);

const briefOf = (c: IncomingConfirm): IncomingConfirmBrief => ({
  id: c.id,
  docNo: c.docNo,
  company: c.company,
  deliveryDate: isYmd(c.date) ? c.date : null,
  type: c.type,
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
// IT재고 색인 · 기기 확인(D1~D2)
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** IT재고 전부로 만든 찾기 색인(화면이 가진 items 또는 서버 listAllAssets 결과) */
export type ReturnIndex = {
  byId: Map<string, Asset>;
  /** S/N(앞뒤 공백 뗀 대문자) → 기기들 */
  bySerial: Map<string, Asset[]>;
  /** 못 읽은 탭 품목 */
  failed: Set<string>;
  /** 모니터 모델(modelKey) → 대표 인치 글자('27인치') — receivingDetail.buildReceivingLive 와 같은 규칙 */
  inchByModel: Record<string, string>;
  /** 모니터 구분 이름(내부재고 · 전체) — 인치 → 구분 이름 고르기 */
  monitorInternal: string[];
  monitorAll: string[];
  /** 구분(bucketOf) — 기기마다 한 번 계산 */
  bucket: (a: Asset) => string;
};

const INTERNAL = new Set(['상품화준비중', '상품화완료']); // lib/filters INTERNAL_STOCK_STATUSES 와 같음(모니터 이름 고르기에만)

/** 모델 글 인치 → 같은 모델 대표 인치 계산(buildReceivingLive 의 inchByModel 부분과 같은 규칙 — 3대 이상 · 2/3 이상) */
function inchByModelOf(assets: readonly Asset[]): Record<string, string> {
  const perModel = new Map<string, Map<string, number>>();
  for (const a of assets) {
    if (a.category !== '모니터') continue;
    const mk = modelKey(a.model ?? '');
    const inch = inchLabelOfText(a.screen ?? '');
    if (!mk || !inch) continue;
    const m = perModel.get(mk) ?? new Map<string, number>();
    m.set(inch, (m.get(inch) ?? 0) + 1);
    perModel.set(mk, m);
  }
  const out: Record<string, string> = {};
  for (const [mk, m] of perModel) {
    let total = 0;
    let best = '';
    let bestN = 0;
    for (const [inch, n] of m) {
      total += n;
      if (n > bestN) {
        best = inch;
        bestN = n;
      }
    }
    if (total >= 3 && bestN * 3 >= total * 2) out[mk] = best;
  }
  return out;
}

/** IT재고 → 색인. 같은 자산번호가 여러 줄이면 먼저 나온 것(buildStockForecast 와 같은 규칙) */
export function buildReturnIndex(assets: readonly Asset[], failedCategories: readonly string[]): ReturnIndex {
  const byId = new Map<string, Asset>();
  const bySerial = new Map<string, Asset[]>();
  const cache = new Map<Asset, string>();
  const bucket = (a: Asset): string => {
    let b = cache.get(a);
    if (b === undefined) {
      b = bucketOf(a.category, whatOf(a));
      cache.set(a, b);
    }
    return b;
  };
  const internal = new Map<string, string>();
  const all = new Map<string, string>();
  for (const a of assets) {
    const id = idKey(a.assetId);
    if (id && !byId.has(id)) byId.set(id, a);
    const sn = String(a.serialNo ?? '').trim().toUpperCase();
    if (sn) {
      const list = bySerial.get(sn);
      if (list) list.push(a);
      else bySerial.set(sn, [a]);
    }
    if (a.category === '모니터') {
      const b = bucket(a);
      const k = codeKey(b);
      if (!all.has(k)) all.set(k, b);
      if (INTERNAL.has(String(a.status ?? '').trim()) && !internal.has(k)) internal.set(k, b);
    }
  }
  return {
    byId,
    bySerial,
    failed: new Set((failedCategories ?? []).map((c) => String(c).trim())),
    inchByModel: inchByModelOf(assets),
    monitorInternal: [...internal.values()],
    monitorAll: [...all.values()],
    bucket,
  };
}

/** 화면크기 글자에서 숫자 하나 — forecast.ts inchOfBucket 과 같은 읽기 */
function inchOfBucket(code: string): number | null {
  const m = /(\d{2}(?:\.\d{1,2})?)/.exec(String(code ?? ''));
  return m ? Number(m[1]) : null;
}

/**
 * 인치 → 모니터 구분 이름(buildStockForecast 의 monitorCodesFor 와 같은 순서): 내부재고 구분 중 숫자가 같은 것 → 없으면 모든 모니터 구분 →
 * 없으면 '24인치(재고 0)'(출고 쪽 이름과 같게). 이름이 여럿이면 null(구분 모름).
 */
function monitorCodeFor(inch: number, idx: ReturnIndex): string | null {
  const near = (code: string) => {
    const n = inchOfBucket(code);
    return n !== null && Math.abs(n - inch) <= 0.05;
  };
  // 확인서에 부가기능(커브드·높이조절…)이 안 적혀 있으므로 일반(접미사 없는) 구분 먼저 — buildStockForecast 의 plainFirst 와 같은 규칙
  const plainFirst = (codes: string[]): string[] => {
    const plain = codes.filter((c) => !monitorKindOf(c));
    return plain.length ? plain : codes;
  };
  const internal = plainFirst(idx.monitorInternal.filter(near));
  if (internal.length) return internal.length === 1 ? internal[0] : null;
  const any = plainFirst(idx.monitorAll.filter(near));
  if (any.length) return any.length === 1 ? any[0] : null;
  return `${inchLabel(inch)}(재고 0)`;
}

/** 번호 없는 모니터 줄의 인치 짐작(IN11): 모델·품목 글 인치(inchOf) → 같은 모델 IT재고 대표 인치 */
function guessMonitorCode(line: Pick<IncomingLine, 'item' | 'model'>, idx: ReturnIndex): string | null {
  let inch = inchOf('', `${line.item ?? ''} ${line.model ?? ''}`);
  if (inch === null) {
    const label = idx.inchByModel[modelKey(line.model ?? '')];
    inch = label ? inchOfBucket(label) : null;
  }
  return inch === null ? null : monitorCodeFor(inch, idx);
}

/** 기기 확인 결과(D1~D2) */
export type ReturnResolve =
  /** 찾음 — category = IT재고 품목이 데스크탑·노트북·모니터면 그것, 아니면 null(D2 다른 품목) · code = bucketOf */
  | { kind: 'found'; by: 'assetId' | 'serial'; asset: Asset; category: ForecastCategory | null; code: string }
  /** 자산번호·S/N 둘 다 없음 또는 S/N 여러 대(D1'') — code = 모니터 인치 짐작(없으면 null = 구분 모름) */
  | { kind: 'noNumber'; category: ForecastCategory; code: string | null; serialMany: boolean }
  /** IT재고에 없음(D1') */
  | { kind: 'notInStock'; category: ForecastCategory }
  /** 모름 — tabFailed = 그 품목 탭을 못 읽음(Y8) / false = 다른 탭을 못 읽어 거기 있을 수 있음 */
  | { kind: 'unread'; category: ForecastCategory; tabFailed: boolean };

/**
 * 확인서 줄 → IT재고 기기(D1·D1'·D1''·D2). 자산번호로 찾음 → 못 찾으면 S/N 이 정확히 같은 기기 딱 1대(sameSerialExact) →
 * 번호가 하나도 없거나(또는 자산번호 없이 S/N 여러 대) → noNumber · 그 밖 못 찾음 → 그 품목 탭 못 읽음이면 unread, 다른 탭 못 읽음도 unread(모름), 아니면 notInStock.
 */
export function resolveReturnDevice(line: Pick<IncomingLine, 'category' | 'assetId' | 'serial' | 'item' | 'model'>, idx: ReturnIndex): ReturnResolve {
  const cat = line.category;
  const id = idKey(line.assetId);
  const sn = String(line.serial ?? '').trim().toUpperCase();
  const found = (a: Asset, by: 'assetId' | 'serial'): ReturnResolve => ({ kind: 'found', by, asset: a, category: isCat(a.category) ? a.category : null, code: idx.bucket(a) });
  if (id) {
    const a = idx.byId.get(id);
    if (a) return found(a, 'assetId');
  }
  let serialMany = false;
  if (sn) {
    const list = (idx.bySerial.get(sn) ?? []).filter((a) => sameSerialExact(a.serialNo, line.serial));
    if (list.length === 1) return found(list[0], 'serial');
    serialMany = list.length > 1;
  }
  if (!id && (!sn || serialMany)) {
    if (idx.failed.has(cat)) return { kind: 'unread', category: cat, tabFailed: true };
    return { kind: 'noNumber', category: cat, code: cat === '모니터' ? guessMonitorCode(line, idx) : null, serialMany };
  }
  if (idx.failed.has(cat)) return { kind: 'unread', category: cat, tabFailed: true };
  if (idx.failed.size) return { kind: 'unread', category: cat, tabFailed: false };
  return { kind: 'notInStock', category: cat };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 확인서·줄 판정(C1~C6 · L1~L5)
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════

export type IncomingConfirmClass =
  | { kind: 'skip' }
  | { kind: 'ex'; key: 'hold' | 'noDate' | 'notOurs' | 'brokenSwap' }
  | { kind: 'lines' };

/** 확인서 한 장(§4-1 C1~C6) */
export function classifyIncomingConfirm(c: Pick<IncomingConfirm, 'type' | 'salesDeleted' | 'status' | 'date' | 'direct' | 'notOurs' | 'brokenSwap'>, today: string): IncomingConfirmClass {
  const type = String(c.type ?? '').trim();
  if (type !== '철수' && type !== '교체') return { kind: 'skip' };
  if (c.salesDeleted) return { kind: 'skip' };
  const status = String(c.status ?? '').trim();
  if (status === '취소') return { kind: 'skip' };
  const d = isYmd(c.date) ? c.date : null;
  if (d && d < shiftYmd(today, -INCOMING_WINDOW_DAYS)) return { kind: 'skip' };
  if (status === '보류') return { kind: 'ex', key: 'hold' };
  if (!d) return { kind: 'ex', key: 'noDate' };
  if (c.direct || c.notOurs) return { kind: 'ex', key: 'notOurs' };
  if (type === '교체' && c.brokenSwap) return { kind: 'ex', key: 'brokenSwap' };
  return { kind: 'lines' };
}

/** 줄 판정(§4-2) */
export type IncomingLineState =
  | { kind: 'candidate'; when: IncomingWhen; band: IncomingBand | null }
  | { kind: 'reportReason'; reason: MissingReason }
  | { kind: 'reportedIn' }
  | { kind: 'old' };

/** 확인서의 반출 보고 안 들어옴 → 지금 줄 열쇠마다 이유(보고에 적힌 옛 열쇠를 findLineByKey 로 지금 줄에 맞춤) */
function missingByLine(c: Pick<IncomingConfirm, 'lines' | 'report'>): Map<string, MissingReason> {
  const out = new Map<string, MissingReason>();
  for (const m of c.report?.missing ?? []) {
    const hit = findLineByKey(c.lines, m.lineKey);
    if (hit && !out.has(hit.lineKey)) out.set(hit.lineKey, m.reason);
  }
  return out;
}

function lineState(
  c: Pick<IncomingConfirm, 'date' | 'report'>,
  missing: Map<string, MissingReason>,
  line: Pick<IncomingLine, 'lineKey'>,
  today: string,
  nextBd: string,
): IncomingLineState {
  if (c.report) {
    const reason = missing.get(line.lineKey);
    if (!reason) return { kind: 'reportedIn' };
    return reason === '다음에 회수' ? { kind: 'candidate', when: 'nextTime', band: null } : { kind: 'reportReason', reason };
  }
  const d = isYmd(c.date) ? c.date : null;
  if (!d) return { kind: 'old' };
  if (d >= today) return { kind: 'candidate', when: 'dated', band: d <= today ? 'today' : d <= nextBd ? 'next' : 'later' };
  if (d >= shiftYmd(today, -INCOMING_LATE_DAYS)) return { kind: 'candidate', when: 'late', band: null };
  return { kind: 'old' };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
// IT 재고 상자 — buildIncoming · mergeIncoming
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════

const EX_META: Record<string, { label: string; unit: '건' | '대'; order: number }> = {
  hold: { label: '보류(③ 처리여부)', unit: '건', order: 1 },
  noDate: { label: '철수·교체 날짜 없음', unit: '건', order: 2 },
  notOurs: { label: '상대방(위탁사)이 회수 — 우리 창고로 안 들어와요', unit: '건', order: 3 },
  brokenSwap: { label: '고장 교체(수리대기로 들어와 바로 재고가 아님)', unit: '대', order: 4 },
  reportedIn: { label: '반출 보고로 이미 들어옴', unit: '대', order: 6 },
  reportedButRented: { label: '반출 보고엔 들어옴인데 IT재고 위치가 아직 임대중 — 반출 보고의 재고 넣기를 확인해 주세요', unit: '대', order: 7 },
  // 7.5 — 위 경고와 짝(같은 '반출 보고로 들어옴' 갈래에서 갈라짐)이라 바로 아래에 붙임. order 는 정렬 열쇠일 뿐이라 기존 값은 하나도 안 바뀜
  reportedThenOut: { label: '반출로 들어왔다가 다시 나감 — 정상(지금 임대중)', unit: '대', order: 7.5 },
  alreadyIn: { label: '이미 들어옴(IT재고 위치가 임대중 아님 — 재고·수리 등)', unit: '대', order: 8 },
  reshipped: { label: '회수 기록 있음(회수 뒤 다시 나감)', unit: '대', order: 9 },
  assignedOut: { label: '다른 출고 확인서에 이미 배정', unit: '대', order: 10 },
  dup: { label: '같은 기기가 확인서 두 장(빠른 날짜 한 번만 셈)', unit: '대', order: 11 },
  notInStock: { label: 'IT재고에 없는 자산번호·S/N(위탁사 장비·번호 오타일 수 있음)', unit: '대', order: 12 },
  unknownTab: { label: 'IT재고에서 못 찾음 — 못 읽은 탭에 있을 수 있어 모름', unit: '대', order: 13 },
  otherCat: { label: '다른 품목(IT재고 품목이 데스크탑·노트북·모니터가 아님)', unit: '대', order: 14 },
};

export type IncomingInput = {
  /** IT재고 전부(필터 전 — 화면 items 또는 서버 listAllAssets) */
  assets: readonly Asset[];
  /** 못 읽은 탭 품목 */
  failedCategories: readonly string[];
  data: IncomingData;
  /** 출고 예정 자료(D5 — 납품·교체 칸에 배정된 자산번호는 안 셈). 없으면 D5 안 봄 */
  forecastData?: ForecastData | null;
};

type ExAcc = { label: string; unit: '건' | '대'; order: number; count: number; details: string[]; confirms: Map<string, IncomingConfirmBrief> };

function addRef(refs: Map<string, IncomingConfirmRef>, b: IncomingConfirmBrief, when: IncomingWhen, band: IncomingBand | null) {
  const k = `${b.id}\u0000${when}`;
  const cur = refs.get(k);
  if (cur) cur.count++;
  else refs.set(k, { ...b, count: 1, when, band });
}
const sortRefs = (refs: Map<string, IncomingConfirmRef>): IncomingConfirmRef[] => [...refs.values()].sort(byDate);

/** 출고 확인서 칸에 이미 배정된 자산번호(③ 취소 아닌 확인서 — D5) */
function assignedOutIds(data: ForecastData | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const c of data?.confirms ?? []) {
    if (String(c.status ?? '').trim() === '취소') continue;
    for (const line of c.lines ?? []) for (const s of line.slots ?? []) {
      const id = idKey(s.assetId);
      if (id) out.add(id);
    }
  }
  return out;
}

/** 들어올 예정 계산(순수) — §4-1~4-3 */
export function buildIncoming(input: IncomingInput): IncomingForecast {
  const { data } = input;
  const idx = buildReturnIndex(input.assets, input.failedCategories);
  const today = data.today;
  const nextBd = data.nextBusinessDay;
  const assigned = assignedOutIds(input.forecastData);

  const rows = new Map<ForecastCategory, Map<string, { code: string; count: number; refs: Map<string, IncomingConfirmRef> }>>();
  const unknown = new Map<ForecastCategory, { count: number; refs: Map<string, IncomingConfirmRef> }>();
  for (const c of FORECAST_CATEGORIES) {
    rows.set(c, new Map());
    unknown.set(c, { count: 0, refs: new Map() });
  }
  const counted = new Map<string, IncomingConfirmRef>();
  const ex = new Map<string, ExAcc>();
  const addEx = (key: string, n: number, b?: IncomingConfirmBrief, detail?: string, meta?: { label: string; unit: '건' | '대'; order: number }) => {
    const m = meta ?? EX_META[key] ?? { label: key, unit: '대' as const, order: 20 };
    let e = ex.get(key);
    if (!e) {
      e = { label: m.label, unit: m.unit, order: m.order, count: 0, details: [], confirms: new Map() };
      ex.set(key, e);
    }
    e.count += n;
    if (b && !e.confirms.has(b.id)) e.confirms.set(b.id, b);
    if (detail && e.details.length < DETAILS_MAX) e.details.push(detail);
  };
  const countIn = (cat: ForecastCategory, code: string | null, b: IncomingConfirmBrief, when: IncomingWhen, band: IncomingBand | null) => {
    if (code) {
      const m = rows.get(cat)!;
      const k = codeKey(code);
      let r = m.get(k);
      if (!r) {
        r = { code, count: 0, refs: new Map() };
        m.set(k, r);
      }
      r.count++;
      addRef(r.refs, b, when, band);
    } else {
      const u = unknown.get(cat)!;
      u.count++;
      addRef(u.refs, b, when, band);
    }
    addRef(counted, b, when, band);
  };

  // 날짜 빠른 순(같은 기기 두 장 → 빠른 날짜 한 번 — IN9)
  const sorted = [...data.confirms].sort((a, b) => byDate(briefOf(a), briefOf(b)));
  const seen = new Set<string>();

  for (const c of sorted) {
    const cls = classifyIncomingConfirm(c, today);
    if (cls.kind === 'skip') continue;
    const b = briefOf(c);
    if (cls.kind === 'ex') {
      addEx(cls.key, cls.key === 'brokenSwap' ? Math.max(1, c.lines.length) : 1, b);
      continue;
    }
    const miss = missingByLine(c);
    const recoverySince = isYmd(c.date) ? shiftYmd(c.date, -INCOMING_RECOVERY_LOOKBACK_DAYS) : '';
    for (const line of c.lines) {
      if (!isCat(line.category)) continue;
      const st = lineState(c, miss, line, today, nextBd);
      if (st.kind === 'old') continue;
      if (st.kind === 'reportReason') {
        addEx(`report:${st.reason}`, 1, b, undefined, { label: `반출 보고: ${st.reason}`, unit: '대', order: 5 });
        continue;
      }
      const res = resolveReturnDevice(line, idx);
      const label = line.assetId || (line.serial ? `S/N ${line.serial}` : line.model || line.item);
      if (st.kind === 'reportedIn') {
        if (res.kind === 'found' && String(res.asset.status ?? '').trim() === RENTED) {
          // 반출일 이후(같은 날 포함) 출고 토막 = 회수해 왔다가 다시 나간 기기 → 경고가 아니라 '정상' 줄로(숫자는 그대로 보임).
          // 반출일은 그 확인서의 **가장 늦게 저장된** 보고 날짜(IncomingReport.reportDate) — 실제 그 줄이 들어온 보고보다 늦을 수 있는데,
          // 늦을수록 '이후'로 보는 출고가 줄어 경고가 그대로 남는 쪽(안전)이라 그대로 씀.
          const rd = c.report?.reportDate ?? '';
          const out = outboundAfter(res.asset.history, rd);
          if (out) addEx('reportedThenOut', 1, b, `${res.asset.assetId} — 반출 ${shortYmd(rd)} → ${out} 출고`);
          else addEx('reportedButRented', 1, b, `${res.asset.assetId} — ${c.company || '(업체 없음)'}`);
        } else addEx('reportedIn', 1, b);
        continue;
      }
      const { when, band } = st;
      switch (res.kind) {
        case 'unread':
          if (res.tabFailed) addEx(`unreadable:${res.category}`, 1, b, undefined, { label: `${res.category} 탭을 못 읽어 들어올 예정 반영 못 함`, unit: '대', order: 15 });
          else addEx('unknownTab', 1, b, label);
          break;
        case 'notInStock':
          addEx('notInStock', 1, b, `${label} — ${c.company || '(업체 없음)'}`);
          break;
        case 'noNumber':
          countIn(res.category, res.code, b, when, band);
          break;
        case 'found': {
          const a = res.asset;
          const aid = idKey(a.assetId);
          if (!res.category) {
            addEx('otherCat', 1, b, `${a.assetId} (${a.category})`);
            break;
          }
          if (idx.failed.has(res.category)) {
            addEx(`unreadable:${res.category}`, 1, b, undefined, { label: `${res.category} 탭을 못 읽어 들어올 예정 반영 못 함`, unit: '대', order: 15 });
            break;
          }
          const status = String(a.status ?? '').trim();
          if (status !== RENTED) {
            addEx('alreadyIn', 1, b, `${a.assetId} — 위치 ${a.location || '빈칸'}(${status || '미정'})`);
            break;
          }
          const rec = recoverySince ? recoveryAfter(a.history, recoverySince) : '';
          if (rec) {
            addEx('reshipped', 1, b, `${a.assetId} — ${rec} 회수 뒤 다시 나감`);
            break;
          }
          if (aid && assigned.has(aid)) {
            addEx('assignedOut', 1, b, a.assetId);
            break;
          }
          if (aid && seen.has(aid)) {
            addEx('dup', 1, b, `${a.assetId} — ${c.company || '(업체 없음)'}`);
            break;
          }
          if (aid) seen.add(aid);
          countIn(res.category, res.code, b, when, band);
          break;
        }
      }
    }
  }

  const categories: IncomingCategoryTotal[] = FORECAST_CATEGORIES.map((cat) => {
    if (idx.failed.has(cat)) return { category: cat, count: 0, unknown: 0, unknownConfirms: [], unreadable: true };
    const known = [...rows.get(cat)!.values()].reduce((s, r) => s + r.count, 0);
    const u = unknown.get(cat)!;
    return { category: cat, count: known + u.count, unknown: u.count, unknownConfirms: sortRefs(u.refs) };
  });

  const outRows: IncomingRow[] = [];
  for (const cat of FORECAST_CATEGORIES) {
    if (idx.failed.has(cat)) continue;
    const list = [...rows.get(cat)!.values()]
      .map((r) => ({ category: cat, code: r.code, count: r.count, confirms: sortRefs(r.refs) }))
      .sort((x, y) => y.count - x.count || x.code.localeCompare(y.code));
    outRows.push(...list);
  }

  const excluded: IncomingExcluded[] = [...ex.values()]
    .sort((x, y) => x.order - y.order || x.label.localeCompare(y.label))
    .map((e) => ({
      label: e.label,
      count: e.count,
      unit: e.unit,
      ...(e.details.length ? { details: e.details } : {}),
      ...(e.confirms.size ? { confirms: [...e.confirms.values()].sort(byDate) } : {}),
    }));

  const warnings: IncomingWarning[] = [];
  if (data.reportsFailed) warnings.push({ key: 'reports', text: '반출 보고를 못 읽어 IT재고 상태만으로 셌어요 — 미회수 이유를 못 읽어 분실·고객 보관도 섞였을 수 있어요.' });
  else if (data.reportsColumnsMissing) warnings.push({ key: 'reportColumns', text: '반출 보고의 확인서 칸(SQL 블록 C)이 없어 반출 보고 없이 셌어요.' });
  if (data.modesFailed) warnings.push({ key: 'modes', text: '위탁·직송 칸을 못 읽어 상대방(위탁사)이 회수하는 건도 섞였을 수 있어요.' });

  return { categories, rows: outRows, excluded, confirms: sortRefs(counted), warnings };
}

/**
 * 출고 예정 결과에 들어올 예정 칸을 더함(§4-4). **forecast 의 칸은 바꾸지 않음**(새 객체에 그대로 펼친 뒤 칸만 더함 — 출고 숫자 글자까지 그대로).
 * incoming = null(못 읽음·아직)이면 들어옴 0·afterIncoming = free·incomingReady false.
 * 들어옴만 있는 구분은 stock 0 줄로 그 품목 줄들 맨 뒤에(많은 순) — 기존 줄 순서는 그대로.
 * 못 읽은 탭 품목(forecast 또는 incoming 의 unreadable)은 0.
 */
export function mergeIncoming(forecast: StockForecast, incoming: IncomingForecast | null): StockForecastWithIncoming {
  const incCat = new Map<ForecastCategory, IncomingCategoryTotal>();
  const incRows = new Map<string, IncomingRow>();
  for (const c of incoming?.categories ?? []) incCat.set(c.category, c);
  for (const r of incoming?.rows ?? []) incRows.set(`${r.category}\u0000${codeKey(r.code)}`, r);
  const unreadable = new Set<ForecastCategory>();
  for (const c of forecast.categories) if (c.unreadable) unreadable.add(c.category);
  for (const c of incoming?.categories ?? []) if (c.unreadable) unreadable.add(c.category);

  const categories: ForecastCategoryWithIncoming[] = forecast.categories.map((c) => {
    const inc = unreadable.has(c.category) ? undefined : incCat.get(c.category);
    const n = inc?.count ?? 0;
    return {
      ...c,
      incoming: n,
      incomingUnknown: inc?.unknown ?? 0,
      afterIncoming: c.free + n,
      incomingUnknownRefs: inc?.unknownConfirms.slice() ?? [],
    };
  });

  // 품목 순서 = FORECAST_CATEGORIES(buildStockForecast 도 이 순서로 묶어 내보냄 → 기존 줄 순서 그대로), 품목 안 = 기존 줄 → 들어옴만 줄(많은 순)
  const used = new Set<string>();
  const existing = new Map<string, ForecastRowWithIncoming[]>();
  for (const r of forecast.rows) {
    const k = `${r.category}\u0000${codeKey(r.code)}`;
    const inc = unreadable.has(r.category) ? undefined : incRows.get(k);
    if (inc) used.add(k);
    const n = inc?.count ?? 0;
    const list = existing.get(r.category) ?? [];
    list.push({ ...r, incoming: n, afterIncoming: r.free + n, incomingRefs: inc?.confirms.slice() ?? [], incomingOnly: false });
    existing.set(r.category, list);
  }
  const added = new Map<string, ForecastRowWithIncoming[]>();
  for (const [k, inc] of incRows) {
    if (used.has(k) || unreadable.has(inc.category) || inc.count <= 0) continue;
    const list = added.get(inc.category) ?? [];
    list.push({
      category: inc.category,
      code: inc.code,
      stock: 0,
      today: 0,
      next: 0,
      later: 0,
      remaining: 0,
      reserved: 0,
      free: 0,
      reservedNames: [],
      newPending: 0,
      confirms: [],
      incoming: inc.count,
      afterIncoming: inc.count,
      incomingRefs: inc.confirms.slice(),
      incomingOnly: true,
    });
    added.set(inc.category, list);
  }
  const cats: string[] = [...FORECAST_CATEGORIES];
  for (const c of existing.keys()) if (!cats.includes(c)) cats.push(c); // 그 밖 품목(없음 — 혹시 생기면 뒤에)
  const rows: ForecastRowWithIncoming[] = [];
  for (const cat of cats) {
    rows.push(...(existing.get(cat) ?? []));
    rows.push(...(added.get(cat) ?? []).sort((x, y) => y.incoming - x.incoming || x.code.localeCompare(y.code)));
  }

  return {
    ...forecast,
    categories,
    rows,
    incomingReady: incoming !== null,
    incomingConfirms: incoming?.confirms.slice() ?? [],
    incomingExcluded: incoming?.excluded.slice() ?? [],
    incomingWarnings: incoming?.warnings.slice() ?? [],
  };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 확인서 목록 회수 요약 · 상세 회수할 기기
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** 요약·상세가 받는 확인서 한 장(서버가 ① 을 parseReturnConfirmRow 로 읽은 것 — IT 줄만) */
export type ReturnConfirmLines = {
  id: string;
  type: '철수' | '교체';
  ver: number;
  /** 철수·교체 날짜(IN7 회수 토막 비교 — null = 없음) */
  date: string | null;
  lines: IncomingLine[];
};

/** 확인서 IT 줄(parseReturnConfirmRow 결과) → IncomingLine(화면으로 가는 칸만 — 순번·품목 판정 여부 등은 뺌). 서버 읽기 둘이 같이 씀 */
export function incomingLinesOf(view: { lines: readonly ConfirmLine[] }): IncomingLine[] {
  const out: IncomingLine[] = [];
  for (const l of view.lines) {
    if (!l.selectable || !l.category || !isCat(l.category)) continue;
    out.push({ lineKey: l.lineKey, category: l.category, item: l.item, model: l.model, maker: l.maker, assetId: l.assetId, serial: l.serial });
  }
  return out;
}

/** 줄 하나의 요약 자리(품목·구분 글자·상태) */
function summaryPlace(line: IncomingLine, res: ReturnResolve): { category: WithdrawalCategory; label: string; state: ReturnSummaryState } {
  switch (res.kind) {
    case 'found': {
      const cat = res.category ?? line.category;
      return res.category ? { category: cat, label: res.code, state: 'known' } : { category: line.category, label: `${line.category} 구분 모름`, state: 'unknown' };
    }
    case 'noNumber':
      return res.code ? { category: res.category, label: res.code, state: 'known' } : { category: res.category, label: `${res.category} 구분 모름`, state: 'unknown' };
    case 'notInStock':
      return { category: res.category, label: `${res.category} 재고에 없음`, state: 'none' };
    case 'unread':
      return { category: res.category, label: `${res.category} 사양 못 읽음`, state: 'unread' };
  }
}

/**
 * 확인서 목록 '품목 · 사양' 칸 회수 요약(IN17) — 'head' = '회수 데스크탑 2 · 모니터 1', 'detail' = 'I5고사데 1 · 24인치 1'.
 * 지금 상태(임대중인지)와 상관없이 확인서의 IT 줄 전부(무엇이 들어오는지 보여 주기 — 셈은 상자 몫). 자산번호는 결과에 없음.
 * sheetFailedAll = 시트를 전혀 못 읽음(idx 는 빈 재고 + 전 품목 failed 로 만든 것).
 */
export function summarizeReturnDevices(c: ReturnConfirmLines, idx: ReturnIndex, sheetFailedAll = false): ReturnSummary {
  const lines = c.lines.filter((l) => isCat(l.category));
  const groups = new Map<string, ReturnSummaryGroup>();
  const cats = new Map<WithdrawalCategory, number>();
  let unread = 0;
  for (const line of lines) {
    const p = summaryPlace(line, resolveReturnDevice(line, idx));
    if (p.state === 'unread') unread++;
    cats.set(p.category, (cats.get(p.category) ?? 0) + 1);
    const k = `${p.category}\u0000${p.state}\u0000${codeKey(p.label)}`;
    const g = groups.get(k);
    if (g) g.count++;
    else groups.set(k, { category: p.category, label: p.label, count: 1, state: p.state });
  }
  const catOrder = (cat: string) => (FORECAST_CATEGORIES as readonly string[]).indexOf(cat);
  const stateOrder: Record<ReturnSummaryState, number> = { known: 0, unknown: 1, none: 2, unread: 3 };
  const groupList = [...groups.values()].sort(
    (x, y) => catOrder(x.category) - catOrder(y.category) || stateOrder[x.state] - stateOrder[y.state] || y.count - x.count || x.label.localeCompare(y.label),
  );
  const categories = FORECAST_CATEGORIES.filter((cat) => cats.has(cat)).map((cat) => ({ category: cat, count: cats.get(cat)! }));
  return {
    confirmId: c.id,
    ver: c.ver,
    type: c.type,
    itCount: lines.length,
    categories,
    groups: groupList,
    sheet: unread === 0 ? 'ok' : sheetFailedAll ? 'failed' : 'partial',
    head: categories.length ? `회수 ${categories.map((x) => `${x.category} ${x.count}`).join(' · ')}` : '',
    detail: groupList
      .filter((g) => g.state !== 'unread')
      .map((g) => `${g.label} ${g.count}`)
      .join(' · '),
  };
}

/** 줄마다 반출 상태(lineReturnStates 결과) */
export type ReturnLineStates = { reportsRead: boolean; byLine: Record<string, ReturnDeviceReturn> };

/**
 * 상세 줄마다 반출 상태(IN19) — reports = 시험 아닌 보고·저장된 순서(confirmSource.earlierReportsByConfirm 의 progressReports).
 * 들어옴 = 어느 보고든 기기가 그 줄(그 기기가 처음 들어온 보고) · 미회수 = 가장 늦게 저장된 보고의 안 들어옴(들어옴 아닌 줄만) · 그 밖 = 아직.
 * reports = null 이면 보고를 못 읽음(모든 줄 'unknown').
 */
export function lineReturnStates(
  confirmId: string,
  lines: readonly Pick<IncomingLine, 'lineKey'>[],
  reports: readonly ProgressReport[] | null,
): ReturnLineStates {
  const byLine: Record<string, ReturnDeviceReturn> = {};
  if (!reports) {
    for (const l of lines) byLine[l.lineKey] = { state: 'unknown' };
    return { reportsRead: false, byLine };
  }
  const mine = reports.filter((r) => r.confirmIds.includes(confirmId));
  for (const r of mine) {
    for (const u of r.units) {
      const ref = u.confirmLine;
      if (!ref || ref.confirmId !== confirmId) continue;
      const hit = findLineByKey(lines, ref.lineKey);
      if (hit && !byLine[hit.lineKey]) byLine[hit.lineKey] = { state: 'in', reportId: r.id, reportDate: r.reportDate };
    }
  }
  const latest = mine.length ? mine[mine.length - 1] : null;
  if (latest) {
    for (const m of latest.missing) {
      if (m.confirmId !== confirmId) continue;
      const hit = findLineByKey(lines, m.lineKey);
      if (hit && !byLine[hit.lineKey]) byLine[hit.lineKey] = { state: 'missing', reason: m.reason, text: m.text, reportId: latest.id, reportDate: latest.reportDate };
    }
  }
  for (const l of lines) if (!byLine[l.lineKey]) byLine[l.lineKey] = { state: 'none' };
  return { reportsRead: true, byLine };
}

/** 상세 '회수할 기기' 줄들(IN19) — 확인서 줄 순서 그대로. 비고 원문은 안 보냄(recoveredOn 날짜만) */
export function buildReturnDeviceViews(c: ReturnConfirmLines, idx: ReturnIndex, ret: ReturnLineStates): ReturnDeviceView[] {
  const recoverySince = isYmd(c.date) ? shiftYmd(c.date, -INCOMING_RECOVERY_LOOKBACK_DAYS) : '';
  return c.lines
    .filter((l) => isCat(l.category))
    .map((line) => {
      const res = resolveReturnDevice(line, idx);
      let stock: ReturnDeviceStock;
      let code = '';
      let spec = '';
      switch (res.kind) {
        case 'found': {
          const a = res.asset;
          const status = String(a.status ?? '').trim();
          code = res.category ? res.code : '';
          spec = simpleSpecOf(a);
          stock = {
            state: 'found',
            by: res.by,
            assetId: a.assetId,
            category: a.category,
            status,
            location: String(a.location ?? '').trim(),
            rented: status === RENTED,
            recoveredOn: recoverySince ? recoveryAfter(a.history, recoverySince) : '',
          };
          break;
        }
        case 'noNumber':
          code = res.code ?? '';
          stock = { state: 'noNumber', serialMany: res.serialMany };
          break;
        case 'notInStock':
          stock = { state: 'none' };
          break;
        default:
          stock = { state: 'unread' };
      }
      return {
        lineKey: line.lineKey,
        category: line.category,
        item: line.item,
        model: line.model,
        maker: line.maker,
        assetId: line.assetId,
        serial: line.serial,
        code,
        spec,
        stock,
        ret: ret.byLine[line.lineKey] ?? { state: ret.reportsRead ? 'none' : 'unknown' },
      };
    });
}
