/**
 * 출고 준비 리스트 — 순수 타입/헬퍼(클라이언트·서버 공용).
 * 원본: first-as-search backoffice (fetchImportantEvents · setPrepStart · PrepReportModal buildMessage).
 * 원본은 복합기 준비용이라 IT 일정을 "빼고", 여기는 반대로 IT 일정"만" 보여줍니다.
 */

export type PrepEntry = {
  overhaul_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  handed_off?: boolean | null;
};
export type PrepChecks = Record<string, PrepEntry>;
export type PrepStage = 'overhaul' | 'start' | 'complete';

export const KAKAO_ROOM = '! IT 출고';

export const IT_KEYWORDS = /(모니터|노트북|데스크탑|데스크톱|nas|나스|맥북|갤럭시북)/i;
// 제목에 "IT"가 독립 토큰으로 있으면(예: "★IT/위탁납품/...") IT 일정 — 통합캘린더 IT 필터와 같은 기준
const IT_TOKEN = /(^|[^A-Za-z])IT([^A-Za-z]|$)/;
const LEAVE_KEYWORDS = /(연차|반차|월차|휴가|경조사|교육)/;
const DIRECT_DELIVERY_KEYWORDS = ['직송', '고인돌', '신성씨앤에스', '이엠데이타', '후지필름', '네오정보'];

/**
 * IT 출고 준비 대상인지 — **제목**에 IT 표시/키워드가 있고, 휴가·직송이 아닌 일정.
 * 메모(물품 줄)는 보지 않습니다: 같은 현장의 복합기 일정 메모에 노트북이 같이 적혀 있어
 * 한 현장이 두 번 뜨던 문제(광명엔지니어링) 때문.
 */
export function isItPrepTarget(title: string, _description: string): boolean {
  void _description;
  if (LEAVE_KEYWORDS.test(title)) return false;
  if (DIRECT_DELIVERY_KEYWORDS.some((k) => title.includes(k))) return false;
  return IT_TOKEN.test(title) || IT_KEYWORDS.test(title);
}

const KIND_SEG = /(납품|교체|철수|회수)(\([^)]*\))?\s*$/;
const ITEM_NOISE = /^(소모품|전자|확인서\S*|확인서서명필수)$/;
/** 위탁 구분 칸(위탁납품·위탁철수…) — lib/salesConfirms/deliveryMode.ts EVENT_CONSIGN_KIND 와 같은 꼴(같이 고칠 것) */
const CONSIGN_KIND_SEG = /위탁(?:납품|교체|철수|회수)(?:\([^)]*\))?\s*$/;
/**
 * 제목 맨 앞 ★(U+2605) — 준비 태그·앞 공백을 뗀 뒤 첫 글자. lib/salesConfirms/deliveryMode.ts titleLeadStar 사본
 * (이 파일은 import 없이 Node 로 바로 돌려 보는 파일이라 따로 둠 — 같이 고칠 것).
 */
const leadStarOf = (title: string): boolean =>
  title.replace(/^\s+/, '').replace(/^(?:[^\s/★☆⭐]+?(?:완료|준비중|오버홀)\s+)+/, '').replace(/^\s+/, '').startsWith('★');

/**
 * 네이버 일정 제목 구조 — "…-IT/납품(현장)/퍼스트/운영팀/증설/거래처-현장/품목 2대, 소모품/확인서서명필수".
 * 구분(납품/교체/철수/회수) 칸 k 뒤 "누가" 칸 수에 따라 거래처·품목 자리가 다름(2026-12-10, 설계 docs/tasks/2026-12-10-delivery-mode-badges.md §5-2 — 순서 고정):
 *   1) k+1 '퍼스트' · k+2 '운영팀'(납품·교체·판매)  → 거래처 k+4, 품목 k+5 (예전과 같음 — 유입경로 빈 제목은 여전히 품목을 거래처로 읽음, 알려진 틀림)
 *   2) k+1 '퍼스트'(철수·이전·IT 유지보수)        → 거래처 k+3, 품목 k+4
 *   3) 구분 칸이 '위탁…' 이거나 제목 맨 앞 ★(k+1 = 위탁사) → 거래처 k+3, 품목 k+4
 *   4) 그 밖                                      → 거래처 k+4, 품목 k+5 (예전과 같음)
 * 거래처 칸이 비면 { company: '', items: [] } (guessCompany 가 대신 찾음).
 */
export function parseEventTitle(title: string): { company: string; items: string[] } {
  const parts = title.split('/').map((p) => p.trim());
  const k = parts.findIndex((p) => KIND_SEG.test(p));
  if (k < 0) return { company: '', items: [] };
  let at = k + 4; // 규칙 1·4
  if (parts[k + 1] === '퍼스트' && parts[k + 2] === '운영팀') at = k + 4;
  else if (parts[k + 1] === '퍼스트') at = k + 3;
  else if (CONSIGN_KIND_SEG.test(parts[k]) || leadStarOf(title)) at = k + 3;
  if (!parts[at]) return { company: '', items: [] };
  const items = (parts[at + 1] ?? '')
    .split(/\s*,\s*/)
    .map((s) => s.trim())
    .filter((s) => s && !ITEM_NOISE.test(s));
  return { company: parts[at], items };
}

/** 일정 설명의 "물품 : A 2대, B 1대" 줄을 쉼표로 나눔. */
export function parseItemsFromMemo(memo: string): string[] {
  const m = memo.match(/물품\s*[:：]\s*([^\r\n]+)/);
  if (!m) return [];
  return m[1]
    .split(/\s*,\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 품목 텍스트들의 "N대" 합 — 완료 보고 기기 줄 수 미리 채우기용(없으면 1). */
export function countUnits(items: string[]): number {
  let n = 0;
  for (const it of items) {
    const m = it.match(/(\d+)\s*대/);
    n += m ? Number(m[1]) : 0;
  }
  return Math.max(1, Math.min(n || 1, 50));
}

/** 일정 제목에서 업체명 추정 — "★IT/납품/업체명/..." 같은 슬래시 구분 제목의 가장 그럴듯한 칸. */
export function guessCompany(title: string): string {
  const parsed = parseEventTitle(title).company;
  if (parsed) return parsed;
  const cleaned = title.replace(/^[^가-힣A-Za-z0-9(]+/, '');
  const parts = cleaned.split('/').map((p) => p.trim()).filter(Boolean);
  const skip = /^(IT|납품|교체|철수|위탁납품|일반|현장|익일|당일|오전|오후|\S*(준비중|완료|오버홀))/;
  return parts.find((p) => !skip.test(p) && !IT_KEYWORDS.test(p)) ?? parts[0] ?? title;
}

export function isPrepDone(e: PrepEntry | undefined): boolean {
  return !!e && !!e.completed_at && !e.handed_off;
}
export function isPrepInProgress(e: PrepEntry | undefined): boolean {
  return !!e && !!e.started_at && !e.completed_at;
}
export function isPrepOverhaul(e: PrepEntry | undefined): boolean {
  return !!e && !!e.overhaul_at;
}

/**
 * 담당자 한 명의 단계를 켜고/끕니다. 준비중을 켜면 다른 진행자는 자동 인수(handed_off) 처리.
 */
export function applyPrepStage(checks: PrepChecks, person: string, stage: PrepStage, on: boolean, nowIso: string): PrepChecks {
  const next: PrepChecks = { ...checks };
  const cur = { ...(checks[person] ?? {}) };
  if (stage === 'overhaul') {
    next[person] = { ...cur, overhaul_at: on ? nowIso : null };
  } else if (stage === 'start') {
    if (on) {
      for (const [name, e] of Object.entries(checks)) {
        if (name !== person && e?.started_at && !e.completed_at) {
          next[name] = { ...e, completed_at: nowIso, handed_off: true };
        }
      }
      next[person] = { ...cur, started_at: nowIso, completed_at: null, handed_off: false };
    } else {
      next[person] = { ...cur, started_at: null };
    }
  } else {
    next[person] = { ...cur, completed_at: on ? nowIso : null, handed_off: false };
  }
  return next;
}

/** 네이버 제목에 붙일 태그 — 사람당 하나, 완료 > 준비중 > 오버홀. */
export function prepTitleTags(checks: PrepChecks): string[] {
  return Object.entries(checks)
    .map(([name, e]) =>
      isPrepDone(e) ? `${name}완료` : isPrepInProgress(e) ? `${name}준비중` : isPrepOverhaul(e) ? `${name}오버홀` : null,
    )
    .filter((t): t is string => !!t);
}

export const APPEARANCE_GRADES = ['A', 'B', 'C'] as const;

export type PrepUnit = {
  serial: string;
  assetId: string;
  grade: string;
  /** 자산번호로 자동 조회(IT재고 → 임대리스트) */
  model?: string;
  gubun?: string; // 구분값(예: I7고설노)
  spec?: string; // CPU/RAM/SSD/HDD/VGA
  category?: string; // 데스크탑이면 외관 등급 안 받음
};
export type PrepPhoto = { path: string; url: string; at: string };

export type PrepReport = {
  id: string;
  eventId: string;
  company: string;
  model: string;
  author: string;
  units: PrepUnit[];
  photos: PrepPhoto[];
  checkedItems: string[];
  note: string;
  message: string;
  sentAt: string | null;
  stockApplied: string[];
  /** IT재고 반영을 못 한 기기(자산번호 → 이유). stock_issues 칸이 없으면(SQL 실행 전) 빈 값. */
  stockIssues: PrepStockIssues;
  /** 마지막 저장·발송 시각 — 재고 반영 결과가 아직 없을 때 "처리 중"인지 "끊김"인지 가르는 데 씀 */
  updatedAt: string | null;
};

// ── 4-2 확인서 연결 모드 — 완료 보고 저장·발송의 입력·결과(타입만 — 설계 docs/tasks/2026-11-27-sales-confirm-prep-merge.md §4-D·F9~F14·F23) ──
// 액션 시그니처·화면이 할 일은 lib/salesConfirms/types.ts 맨 아래 4-2 절 주석.

/**
 * 저장 전에 화면 확인이 필요한 것(서버가 저장하지 않고 돌려줌 → 화면이 확인 창 → "예"면 opts.ack 에 넣어 같은 호출을 다시):
 *   noUnits   확인서 모드인데 자산번호·시리얼 있는 칸이 0대(send·resend) — "확인서에 기기가 없어요. 기기 없이 보낼까요?"
 *   dropUnits 지금 보고에 있던 기기가 이번 저장에서 빠짐(확인서에 없음) — 보고에만 적어 둔 기기를 조용히 지우지 않게
 */
export type PrepReportAckKind = 'noUnits' | 'dropUnits';

export type PrepReportSaveOptions = { ack?: PrepReportAckKind[] };

/** 저장·발송 성공 때 같이 오는 것 */
export type PrepReportSaved = {
  /** confirm = 서버가 확인서 기기로 다시 만들어 저장 · draft = 화면이 보낸 기기(예전 모드 또는 확인서를 못 읽음) */
  unitsFrom: 'confirm' | 'draft';
  /** 저장한 기기(보고 줄의 units 와 같음) — 창 갱신용 */
  units: PrepUnit[];
  /** 확인서를 못 읽어 화면이 보낸 기기로 저장함(F23) — 주황 알림 */
  linkWarning?: string;
  /** IT재고를 못 읽어 구분·사양은 예전 보고 값으로 넣음 — 주황 알림 */
  inventoryWarning?: string;
  /** 이번 저장으로 'auto' 로 굳힌 확인서(③ updated_at 이 바뀜 — 열린 확인서 상세는 갱신) */
  autoLinked: { confirmId: string; workUpdatedAt: string | null }[];
};

/** 저장·발송 실패 — needAck 면 아무것도 안 씀, alreadySent 면 처음 발송을 서버가 막음(F14) */
export type PrepReportFail = {
  ok: false;
  error: string;
  needAck?: PrepReportAckKind[];
  /** needAck 에 dropUnits 가 있을 때 빠지는 기기 */
  dropped?: { assetId: string; serial: string }[];
  alreadySent?: true;
};

// ── 재고 반영 결과(완료 보고 → IT재고 위치 '임대중') ─────────────────────
// 반영은 카톡 발송 응답 뒤(after)에 돌아서, 결과를 보고 행(stock_applied·stock_issues)에 적어 두고
// 완료 보고 창·출고 준비 목록·홈이 이 함수로 읽어 "재고 반영 안 됨 n대"를 보여 줌.

export type PrepStockIssue = { reason: 'not_found' | 'error'; message: string; at: string };
export type PrepStockIssues = Record<string, PrepStockIssue>;

/** 결과가 없는 기기를 "끊김"으로 보는 시간 — 발송 뒤 이만큼 지나도 결과가 없으면 다시 반영하라고 알림. */
export const STOCK_PENDING_STALE_MS = 5 * 60_000;

/** IT재고 위치를 바꿔야 하는 자산번호(철수 제외, 대문자, 중복 없이) — sendPrepReport 와 같은 기준. */
export function stockTargetIds(kind: string, units: PrepUnit[]): string[] {
  if (kind === '철수') return [];
  return [...new Set(units.map((u) => (u.assetId ?? '').trim().toUpperCase()).filter(Boolean))];
}

export type PrepStockView = {
  /** 위치를 바꿔야 하는 자산번호 */
  targets: string[];
  /** 반영됨 */
  applied: string[];
  /** 못 함 — 이유 있음 */
  issues: { id: string; reason: PrepStockIssue['reason']; message: string }[];
  /** 아직 결과 없음(처리 중이거나 중간에 끊김) */
  pending: string[];
  /** pending 이 "처리 중"이 아니라 끊긴 것으로 볼 만큼 오래됨 */
  pendingStale: boolean;
  /** 화면에 경고로 띄울 대수 = 못 함 + (끊긴) 결과 없음 */
  problemCount: number;
};

/**
 * 보고 하나의 재고 반영 상태. attempted = 보낸(또는 "고치기만" 한) 보고라 반영을 시도했음 —
 * 아직 안 보낸 보고는 아무것도 경고하지 않음.
 */
export function prepStockView(input: {
  kind: string;
  units: PrepUnit[];
  applied: string[];
  issues: PrepStockIssues;
  attempted: boolean;
  updatedAt: string | null;
  now?: number;
}): PrepStockView {
  const targets = input.attempted ? stockTargetIds(input.kind, input.units) : [];
  const appliedSet = new Set(input.applied);
  const applied = targets.filter((id) => appliedSet.has(id));
  const issues = targets
    .filter((id) => !appliedSet.has(id) && input.issues[id])
    .map((id) => ({ id, reason: input.issues[id].reason, message: input.issues[id].message }));
  const pending = targets.filter((id) => !appliedSet.has(id) && !input.issues[id]);
  const since = input.updatedAt ? Date.parse(input.updatedAt) : NaN;
  const pendingStale = pending.length > 0 && (!Number.isFinite(since) || (input.now ?? Date.now()) - since > STOCK_PENDING_STALE_MS);
  return { targets, applied, issues, pending, pendingStale, problemCount: issues.length + (pendingStale ? pending.length : 0) };
}

// ── 반영한 뒤 사람이 위치를 되돌린 기기(2026-12-29 신고) ──────────────────
// 완료 보고를 보내 IT재고가 '임대중'으로 제대로 바뀐 뒤, 같은 날 사람이 기기 수정 창에서 창고 자리로 되돌리는 일이 있습니다
// (납품일이 며칠 뒤라 아직 안 나간 기기 — 자연스러운 일). 그런데 보고 줄의 stock_applied 에는 그 번호가 그대로 남아 있어
// [🔁 재고 다시 반영]·[✏️ 고치기만] 이 **그 기기를 건너뛰고**, 화면은 "n대 모두 임대중으로 바꿨어요"라고 거짓을 말했어요.
// → 사용자 결정(2026-12-29): **알려만 주고**(저절로 다시 쓰지 않음) 사람이 그 기기만 다시 반영하는 단추.

/**
 * IT재고에서 "나간 기기"로 보는 위치 글자 — app/shipment-prep/reportActions.ts applyStockUnit ·
 * lib/inventory/outboundClear.ts OUT_LOCATION 과 **같아야 함**
 * (이 파일은 import 없이 Node 로 바로 돌려 보는 파일이라 사본 — 위 PREP_TAGS·leadStarOf 와 같은 사정, 같이 고칠 것).
 */
const OUT_LOCATION = '임대중';

/** 반영했다고 적힌 기기인데 지금 위치가 임대중이 아닌 것 */
export type PrepStockDrift = { id: string; now: string };

/**
 * 어긋남을 **언제까지** 보나 — 기준 날짜(보낸 날과 일정 날짜 중 늦은 쪽)로부터 이 날 수.
 * 이걸 없애면 **몇 달 전 보고 창을 열기만 해도** 그 뒤 정상적으로 반출 회수되어 선반에 들어온 기기가
 * 전부 "되돌려졌다"로 뜨고, 누르면 **창고에 멀쩡히 있는 기기가 임대중**이 됩니다(2026-12-29 연동희).
 */
export const PREP_DRIFT_MAX_DAYS = 14;

/**
 * 어긋남으로 **절대 안 보는 상태** — 다시 임대중으로 돌리면 안 되는 기기.
 * `lib/overhaulSpec/apply.ts BLOCKED_STATUSES`(임대중·판매·폐기) 중 임대중을 뺀 것과 같아야 하는데
 * 그 상수는 export 가 아니라 여기 사본입니다(이 파일은 import 0 — 위 PREP_TAGS 와 같은 사정, 같이 고칠 것).
 * 글자는 `lib/types.ts STATUSES` 의 값입니다.
 */
export const PREP_DRIFT_SKIP_STATUSES: readonly string[] = ['판매', '폐기'];

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 'YYYY-MM-DD' + 날 수(UTC 계산 — 시간대 영향 없음). 못 읽으면 '' */
function addDaysYmd(ymd: string, days: number): string {
  if (!YMD_RE.test(ymd)) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * 아직 "되돌려졌나"를 볼 때인가 — 기준 날짜부터 PREP_DRIFT_MAX_DAYS 안.
 * **기준 날짜를 모르면 false**(판정 안 함 — 모를 때는 아무 말도 안 하는 쪽이 안전).
 */
export function prepStockDriftWindowOpen(baseYmd: string, todayYmd: string): boolean {
  if (!YMD_RE.test(baseYmd) || !YMD_RE.test(todayYmd)) return false;
  // 달력에 없는 날(2026-13-99·2026-02-30)은 **판정 안 함** — 정규식만 보면 통과해서 기간이 몇 달씩 열립니다
  if (addDaysYmd(baseYmd, 0) !== baseYmd || addDaysYmd(todayYmd, 0) !== todayYmd) return false;
  const until = addDaysYmd(baseYmd, PREP_DRIFT_MAX_DAYS);
  return !!until && todayYmd <= until;
}

/**
 * applied(= 반영했다고 보고 줄에 적힌 자산번호)와 **지금 IT재고 위치**를 견줌 — 화면·서버가 **이 함수 하나**를 봅니다.
 *
 * 거르는 네 가지(하나라도 걸리면 어긋남 아님):
 *  ① 기준 날짜(보낸 날·일정 날짜 중 늦은 쪽)로부터 PREP_DRIFT_MAX_DAYS 가 지남 → 아예 판정 안 함
 *  ② locations 에 그 번호가 **없음**(못 읽음) — "못 읽음"과 "다름"을 섞지 않습니다
 *  ③ statuses 가 판매·폐기 — 다시 임대중으로 돌리면 안 되는 기기
 *  ④ recovered — **정상적으로 반출 회수되어 돌아온** 기기(비고에 기준 날짜 이후 `… 회수` 토막).
 *     반출 회수는 모니터를 선반에 넣기도 해서 **위치만으로는 못 가립니다** → 비고 판정은 서버가 해서
 *     결과(자산번호 묶음)만 넘깁니다(이 파일에 비고 정규식 사본을 만들지 말 것).
 *
 * 위치 비교는 `.trim()` 만 — 꼬리가 붙은 '임대중 (3층)' 은 **어긋남**으로 봅니다(applyStockUnit 의 already 판정과 같은 성질).
 */
export function prepStockDrifts(input: {
  applied: readonly string[];
  locations: Readonly<Record<string, string>>;
  /** 자산번호 → 지금 상태(없으면 안 거름) */
  statuses?: Readonly<Record<string, string>>;
  /** 기준 날짜 이후 `… 회수` 토막이 비고에 있는 기기(서버가 골라 넘김) */
  recovered?: ReadonlySet<string>;
  /** 기준 날짜 'YYYY-MM-DD' — 보낸 날과 일정 날짜 중 **늦은 쪽**(보고를 납품일 며칠 전에 보내는 일이 있음) */
  baseYmd: string;
  /** 오늘(한국 날짜 'YYYY-MM-DD') */
  todayYmd: string;
}): PrepStockDrift[] {
  if (!prepStockDriftWindowOpen(input.baseYmd, input.todayYmd)) return []; // ①
  const skip = new Set(PREP_DRIFT_SKIP_STATUSES);
  const out: PrepStockDrift[] = [];
  for (const id of input.applied) {
    const now = input.locations[id];
    if (typeof now !== 'string') continue; // ②
    if (now.trim() === OUT_LOCATION) continue;
    if (skip.has(String(input.statuses?.[id] ?? '').trim())) continue; // ③
    if (input.recovered?.has(id)) continue; // ④
    out.push({ id, now: now.trim() });
  }
  return out;
}

/**
 * 되돌려진 위치를 다시 '임대중' 으로 바로잡을 때 자산 이력에 남기는 메모.
 * **lib/assetOutbound.ts PREP_STOCK_MEMO_HEAD('출고 준비 완료 보고 — ')로 시작하면 안 됩니다** —
 * 그러면 parsePrepStockMemo 가 읽어 나간 기기 집계가 **같은 보고를 두 번** 셉니다(그래서 머리말을 다르게 둠).
 */
export const PREP_STOCK_REFIX_MEMO = '출고 반영 — 되돌려진 위치를 임대중으로 다시 바꿈';

/**
 * stock_issues 칸이 아직 없는지(SQL 실행 전) — 좁게만 판정: 오류 문구에 stock_issues 가 있고
 * 42703(칸 없음)·PGRST204(스키마에 칸 없음)·"does not exist"/"could not find" 일 때만.
 * 권한 오류 등을 "칸 없음"으로 보면 기록이 조용히 빠지므로 그런 오류는 그대로 오류로 둠.
 */
export function isMissingStockIssuesColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = error.message ?? '';
  if (!/stock_issues/.test(msg)) return false;
  return error.code === '42703' || error.code === 'PGRST204' || /does not exist|could not find/i.test(msg);
}

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
export function shortDateLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y) return ymd;
  return `${m}/${d}(${DAYS[new Date(y, m - 1, d).getDay()]})`;
}

/** 카톡 보고 문구 — 원본 buildMessage 형식(소요시간 제외). */
export function buildPrepMessage(input: {
  date: string;
  kind: string;
  company: string;
  model: string;
  units: PrepUnit[];
  checked: number;
  totalItems: number;
  author: string;
  photoCount: number;
  albumUrl: string;
  note?: string;
}): string {
  const lines = [
    `[출고준비 완료] ${shortDateLabel(input.date)} ${input.kind || '납품'}`,
    `업체명 : ${input.company || '-'}`,
    `모델명 : ${input.model || '-'}`,
    `기기 : ${input.units.length}대 (자산번호 / 모델 / 구분 / 사양 / 시리얼)`,
    ...input.units.map(
      (u, i) =>
        [`${i + 1}) ${u.assetId || '-'}`, u.model || '-', u.gubun || '-', u.spec || '-', u.serial || '-'].join(' / '),
    ),
    `체크리스트 : ${input.checked}/${input.totalItems}`,
    `작성자 : ${input.author || '-'}`,
  ];
  if (input.note?.trim()) lines.push(`비고 : ${input.note.trim()}`);
  if (input.photoCount > 0) {
    lines.push('', `📷 사진 ${input.photoCount}장 모아보기:`, input.albumUrl);
  }
  return lines.join('\n');
}

/**
 * 제목 앞 준비 태그("홍길동완료 ", "홍길동준비중 ") — lib/salesConfirms/deliveryMode.ts PREP_TAGS 사본
 * (이 파일은 import 없이 Node 로 바로 돌려 보는 파일이라 따로 둠 — 같이 고칠 것. leadStarOf 안의 식도 같은 꼴).
 */
const PREP_TAGS = /^(?:[^\s/★☆⭐]+?(?:완료|준비중|오버홀)\s+)+/;

/**
 * 깨끗한 구분 칸 — 앞머리글(마지막 '-'까지)·★⭐ 를 뗀 나머지가 `[IT ][판매|위탁]종류낱말…[(…)]` 뿐인 칸. m[1] = 종류 낱말 덩어리.
 * 예) "방문세팅 필수-판매납품" → 납품 · "★위탁철수(일반)" → 철수 · "교체회수(일반)" → 교체회수 · "IT A/S 회수 … 후 납품" 의 조각은 아님.
 * (앞머리글은 '-' 중 맞는 자리까지 — 괄호 안 '-' 때문에 마지막 '-' 가 안 맞으면 그 앞 '-')
 */
const CLEAN_KIND_SEG =
  /^(?:.*-)?[\s★☆⭐\uFE0F]*(?:IT\s*)?(?:판매|위탁)?((?:납품|교체|철수|회수)(?:\s*(?:납품|교체|철수|회수))*)(?:\([^)]*\))?[\s★☆⭐\uFE0F]*$/;

/** 낱말로 종류: 철수 → 교체 → 회수(=철수) → 그 밖 납품. 교체 + 회수는 교체(새 기기는 임대중이 맞음) */
function kindOfWords(text: string): string {
  if (text.includes('철수')) return '철수';
  if (text.includes('교체')) return '교체';
  if (text.includes('회수')) return '철수';
  return '납품';
}

/**
 * 제목으로 일정 종류(납품/교체/철수) 추정. 결과가 재고 반영 대상(stockTargetIds — 철수면 0대)·카톡 종류 글자를 정하니 바꿀 때 주의.
 * ① 제목(앞 준비 태그 뗌)을 '/' 로 나눈 칸 중 **처음 나오는 깨끗한 구분 칸**(CLEAN_KIND_SEG 꼴)이 있으면 그 칸 낱말만:
 *    철수·회수(위탁철수 포함) → 철수 · 교체(교체회수 포함) → 교체 · 납품(판매납품·위탁납품 포함) → 납품.
 *    품목·앞머리글의 "(회수X / 제공)"·"(무상회수)"·"…철수 물품 …로 납품" 같은 낱말은 안 봄 — 예전엔 제목 전체를 봐서
 *    판매납품 일정이 '철수'가 되어 완료 보고의 납품 기기가 IT재고 '임대중'으로 안 바뀔 뻔했음(2026-12-10).
 * ② 깨끗한 칸이 없으면(이전·유지보수, 손으로 친 제목, "IT A/S 회수 … 후 납품"처럼 '/' 가 우연히 낀 제목) 예전처럼 제목 전체 낱말.
 *    KIND_SEG(칸 끝이 낱말이면 됨)로 찾지 않는 까닭: 그런 우연한 조각 끝 '납품'을 믿으면 회수한 기기가 '임대중'이 될 수 있음.
 * '회수'는 철수 — 예전엔 납품으로 봐서 회수 일정의 완료 보고가 가져온 기기를 IT재고 '임대중'으로 바꿀 수 있었음(2026-11-30).
 */
export function eventKindOf(title: string): string {
  for (const part of title.replace(/^\s+/, '').replace(PREP_TAGS, '').split('/')) {
    const m = CLEAN_KIND_SEG.exec(part.trim());
    if (m) return kindOfWords(m[1]);
  }
  return kindOfWords(title);
}
