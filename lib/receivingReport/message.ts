/**
 * 입고 보고 카톡('! IT 입고') — 글·날짜·글자 정리·카톡 상태(순수, import 는 타입만 — 브라우저 미리보기도 같은 함수).
 * 설계 docs/tasks/2026-12-02-receiving-kakao.md 맨 위 T1~T8(R16·R17 보다 우선) + §2 글 모양, 검사실 구현 전 보강(2026-12-02).
 * - 글은 서버가 DB 값(입고완료 뒤 저장된 자산번호·위치)으로 만듦(R16). 화면은 같은 함수에 창 값을 넣어 미리보기만.
 * - 글에 없음(T8): 매입가·구매 링크·비고(notes)·주문요청부서·납품처·연락처. 글 안의 링크는 앨범 주소 하나뿐.
 * - 요청자(manager)·요청일(created_at 한국 날짜)은 **구매입고 줄만**(T1·T2), T4 정리 뒤에만.
 * - 날짜는 Intl(timeZone 'Asia/Seoul')로만 — 로컬 Date 메서드 금지(Vercel 은 UTC, 아침 9시 전 하루 어긋남).
 * Node 24 로 바로 돌려 볼 수 있음(타입만 import).
 */
import type { ReceivingKakaoState, ReceivingReportUnit } from './types';

export const EMPTY_MARK = '(미입력)';
/** 요청자 글자 상한(T4 — 코드포인트 기준) */
export const REQUESTER_MAX_CHARS = 20;

const KST = 'Asia/Seoul';
const DAY_MS = 86_400_000;

// ── 날짜(한국) ────────────────────────────────────────────────

const ymdFormat = new Intl.DateTimeFormat('en-CA', { timeZone: KST, year: 'numeric', month: '2-digit', day: '2-digit' });
const weekdayFormat = new Intl.DateTimeFormat('ko-KR', { timeZone: KST, weekday: 'short' });

/** 시각(ISO 문자열·ms·Date) → 한국 날짜 'YYYY-MM-DD'. 못 읽으면 '' */
export function kstDateOf(v: string | number | Date | null | undefined): string {
  if (v === null || v === undefined || v === '') return '';
  const t = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v);
  if (!Number.isFinite(t)) return '';
  const parts = ymdFormat.formatToParts(new Date(t));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const ymd = `${get('year')}-${get('month')}-${get('day')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : '';
}

/** 오늘(한국 날짜) 'YYYY-MM-DD' */
export function kstToday(nowMs: number = Date.now()): string {
  return kstDateOf(nowMs);
}

/** n 일 전(한국 날짜) — 목록 "최근 14일" = kstDaysAgo(13) 이후 */
export function kstDaysAgo(days: number, nowMs: number = Date.now()): string {
  return kstDateOf(nowMs - days * DAY_MS);
}

/** 'YYYY-MM-DD' 가 실제 있는 날짜인지 */
export function isValidYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** 'YYYY-MM-DD' → '12/2' (못 읽으면 원문) */
export function monthDayLabel(ymd: string): string {
  if (!isValidYmd(ymd)) return ymd;
  const [, m, d] = ymd.split('-').map(Number);
  return `${m}/${d}`;
}

/** 'YYYY-MM-DD' → '12/2(수)' — 요일은 그 날 한국 정오(UTC 03:00)를 Intl 한국 시간으로(못 읽으면 원문) */
export function reportDateLabel(ymd: string): string {
  if (!isValidYmd(ymd)) return ymd;
  const [y, m, d] = ymd.split('-').map(Number);
  return `${m}/${d}(${weekdayFormat.format(new Date(Date.UTC(y, m - 1, d, 3)))})`;
}

// ── 글자 정리(T4 + 검사실 보강) ─────────────────────────────────

/** 한 줄 — 줄바꿈·연속 공백을 한 칸으로 */
export function oneLine(v: unknown): string {
  return String(v ?? '').replace(/\s+/g, ' ').trim();
}

/** 한 줄 값, 비면 (미입력) */
function one(v: unknown): string {
  return oneLine(v) || EMPTY_MARK;
}

/** 링크 — http 가 든 낱말, :// 가 든 낱말, www. 로 시작하는 낱말(공백까지 통째로). 글 안 링크는 앨범 주소 하나뿐이게 */
const URL_TOKEN = /\S*(?:https?|:\/\/)\S*|\bwww\.\S*/gi;

// ── 자유 글(vendor·brand·model·note·author) — 전화번호 꼴만 지움(2026-12-02 팀장: 날짜·수량·모델 속 긴 숫자는 살림) ──
// lookbehind 는 안 씀(옛 아이폰 Safari 가 이 파일을 못 읽으면 미리보기 화면이 죽음) — 앞 글자를 잡아 되돌려 넣음.
/** +82 국제 번호(뒤 번호까지 — 앞머리만 있어도 지움) */
const PHONE_PLUS82 = /\+\s?82(?:[-. ]?0?\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4})?(?!\d)/g;
/** 휴대폰·지역번호 0XX-XXXX-XXXX (구분 기호 - . 공백 하나씩·없어도) — 앞이 영문·숫자면 모델 번호로 보고 안 지움 */
const PHONE_LOCAL = /(^|[^0-9A-Za-z])0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/g;
/** 구분 없이 이어 쓴 휴대폰 01XXXXXXXXX */
const PHONE_MOBILE_PLAIN = /(^|[^0-9A-Za-z])01\d{8,9}(?!\d)/g;

// ── 요청자(cleanRequester)만 — 더 세게(T4 그대로): 숫자 9자리 이상 덩어리(하이픈·공백·점을 끼고) ──
/** 국제 번호 앞머리 +82(뒤 번호와 떨어져 있어도) */
const PLUS82 = /\+\s?82/g;
/** 숫자 덩어리 — 숫자 사이에 하이픈·공백·점(여러 종류 하이픈 포함)이 끼어도 이어진 것으로 봄. 앞 + 포함 */
const DIGIT_RUN = /\+?\d(?:[ .\-‐-―−]*\d)*/g;
/** 전화 모양 = 숫자 9자리 이상(구분 기호 있든 없든) */
const PHONE_MIN_DIGITS = 9;

/** 지운 자리 정리 — 빈 괄호·연속 공백·앞뒤에 남은 구분 기호(예: '홍길동 /' · '- 홍길동') */
function tidyAfterRemoval(s: string): string {
  const t = oneLine(s.replace(/[(（[{<]\s*[)）\]}>]/g, ' '));
  return oneLine(t.replace(/^[\s,/·:;|~\-]+|[\s,/·:;|~\-]+$/g, ''));
}

/**
 * 자유 글 정리(vendor·brand·model·author·note): 한 줄로 → 링크 지움 → 전화번호 꼴(+82…·0XX-XXXX-XXXX·01XXXXXXXXX)만 지움.
 * 그 밖 숫자(날짜 2024.11.28·수량·모델 속 긴 숫자)는 그대로. 지운 게 없으면 한 줄로만 만든 값 그대로(앞뒤 기호도 안 건드림). 비면 ''.
 * (자산번호·시리얼·위치는 이 함수를 쓰지 않음)
 */
export function cleanFreeText(v: unknown): string {
  const s = oneLine(v);
  if (!s) return '';
  const removed = s
    .replace(URL_TOKEN, ' ')
    .replace(PHONE_PLUS82, ' ')
    .replace(PHONE_LOCAL, (_m, pre: string) => `${pre} `)
    .replace(PHONE_MOBILE_PLAIN, (_m, pre: string) => `${pre} `);
  return removed === s ? s : tidyAfterRemoval(removed);
}

/**
 * 요청자 정리(T4 — 규칙 그대로): 한 줄로 → 링크 지움 → +82 지움 → 숫자 9자리 이상 덩어리(하이픈·공백·점을 끼고 이어진 것) 지움 →
 * 빈 괄호·남은 구분 기호 정리 → 20자(코드포인트)에서 자름. 비면 '' (글에는 (미입력))
 */
export function cleanRequester(v: unknown): string {
  let s = oneLine(v);
  if (!s) return '';
  s = s.replace(URL_TOKEN, ' ');
  s = s.replace(PLUS82, ' ');
  s = s.replace(DIGIT_RUN, (m) => ((m.match(/\d/g)?.length ?? 0) >= PHONE_MIN_DIGITS ? ' ' : m));
  s = tidyAfterRemoval(s);
  return Array.from(s).slice(0, REQUESTER_MAX_CHARS).join('').trim();
}

// ── 줄 값 ────────────────────────────────────────────────────

const KIND_LABEL: Record<string, string> = {
  구매입고예정: '구매입고',
  렌탈입고예정: '렌탈입고',
  수리입고예정: '수리입고',
};

/** 구분 이름 — 구매입고예정 → 구매입고(그 밖은 끝 '예정'만 뗌) */
export function kindLabel(kind: string): string {
  const k = oneLine(kind);
  return KIND_LABEL[k] ?? (k.replace(/예정$/, '') || EMPTY_MARK);
}

/** 구매입고 줄인지(T2 — 요청자·요청일은 이 줄만) */
export function isPurchaseKind(kind: string): boolean {
  return oneLine(kind) === '구매입고예정';
}

/** 소모성(기타주변기기) — 글에 AUTO- 번호 대신 모델 ×수량 */
export function isConsumableCategory(category: string): boolean {
  return oneLine(category) === '기타주변기기';
}

/** 모델 이름 — 모델명 앞에 브랜드가 이미 있으면 겹쳐 쓰지 않음. 둘 다 비면 '' */
export function modelLabel(brand: string, model: string): string {
  const b = cleanFreeText(brand);
  const m = cleanFreeText(model);
  if (!b) return m;
  if (!m) return b;
  return m.toLowerCase().startsWith(b.toLowerCase()) ? m : `${b} ${m}`;
}

// ── 사본 만들기(T6) ─────────────────────────────────────────────

/** 사본을 만들 재료 — lib/receiving.ts ReceivingEntry 가 그대로 맞음(창 값으로 미리보기할 땐 location·assetId 등을 바꿔 넣음) */
export type ReceivingUnitSource = {
  id: string;
  kind: string;
  category: string;
  brand: string;
  model: string;
  assetId: string;
  serialNumber: string;
  location: string;
  vendor: string;
  quantity: number;
  /** 담당자(구매 = 요청자) — 구매입고 줄만 씀 */
  manager: string;
  /** 대장에 올린 때(timestamptz 문자열) — 구매입고 줄의 요청일 */
  createdAt: string;
};

/** 입고 대장 줄 → 보고 사본 한 줄(T6). 매입가·링크·비고는 재료에도 없음 */
export function reportUnitFrom(src: ReceivingUnitSource): ReceivingReportUnit {
  const purchase = isPurchaseKind(src.kind);
  const q = Number(src.quantity);
  return {
    receivingId: String(src.id ?? ''),
    kind: oneLine(src.kind),
    category: oneLine(src.category),
    brand: cleanFreeText(src.brand),
    model: cleanFreeText(src.model),
    assetId: oneLine(src.assetId),
    serial: oneLine(src.serialNumber),
    location: oneLine(src.location),
    vendor: cleanFreeText(src.vendor),
    quantity: Number.isFinite(q) && q >= 1 ? Math.trunc(q) : 1,
    requester: purchase ? cleanRequester(src.manager) : '',
    requestDate: purchase ? kstDateOf(src.createdAt) : '',
  };
}

// ── 글 ───────────────────────────────────────────────────────

export type ReceivingMessageUnit = Pick<
  ReceivingReportUnit,
  'kind' | 'category' | 'brand' | 'model' | 'assetId' | 'serial' | 'location' | 'vendor' | 'quantity' | 'requester' | 'requestDate'
>;

export type ReceivingMessageInput = {
  /** 보고일 'YYYY-MM-DD'(한국) */
  date: string;
  author: string;
  /** 특이사항 — 비면 줄 없음 */
  note?: string;
  units: readonly ReceivingMessageUnit[];
  /** 0 이면 사진 줄 두 개(📷 · 주소) 없음 */
  photoCount: number;
  /** 공개 앨범 주소(https://<앱>/album?id=<보고 id>) */
  albumUrl: string;
};

type RequestInfo = { name: string; date: string };

/**
 * 줄의 요청 정보(T1~T3) — 구매입고 줄만. 요청자가 비었고 요청일이 없거나 보고일과 같으면(같은 날 만들고 바로 입고완료) 없음(null).
 * 요청자만 비면 (미입력). 요청일이 못 읽는 값이면 날짜 없이.
 */
function requestOf(u: ReceivingMessageUnit, reportDate: string): RequestInfo | null {
  if (!isPurchaseKind(u.kind)) return null;
  const name = cleanRequester(u.requester);
  const date = isValidYmd(u.requestDate) ? u.requestDate : '';
  if (!name && (!date || date === reportDate)) return null;
  return { name: name || EMPTY_MARK, date };
}

const reqKey = (r: RequestInfo) => `${r.name}\u0000${r.date}`;

/**
 * 묶음 하나의 요청 표시 방식(T5 · 검사실 보강 4): 요청 정보 없는 줄은 쌍 세기에서 뺌 →
 * 남은 쌍이 1개면 머리 한 줄(head), 2개 이상이면 줄 끝마다(perLine — 정보 없는 줄엔 표시 없음), 0개면 없음.
 */
function requestMode(units: readonly ReceivingMessageUnit[], reportDate: string): { head: RequestInfo | null; perLine: boolean } {
  const seen = new Map<string, RequestInfo>();
  for (const u of units) {
    const r = requestOf(u, reportDate);
    if (r) seen.set(reqKey(r), r);
  }
  if (seen.size === 1) return { head: [...seen.values()][0], perLine: false };
  return { head: null, perLine: seen.size > 1 };
}

/** 머리 한 줄 — '홍길동 · 11/28(토)' */
const headRequestLabel = (r: RequestInfo) => (r.date ? `${r.name} · ${reportDateLabel(r.date)}` : r.name);
/** 짧게 — '홍길동 11/28' */
const shortRequestLabel = (r: RequestInfo) => (r.date ? `${r.name} ${monthDayLabel(r.date)}` : r.name);

/** 여러 대 글의 기기 한 줄(번호 뒤) — 소모품은 모델 ×수량(AUTO- 번호 안 보임) */
function unitLine(u: ReceivingMessageUnit): string {
  const model = modelLabel(u.brand, u.model) || EMPTY_MARK;
  const loc = oneLine(u.location);
  if (isConsumableCategory(u.category)) {
    return `${one(u.category)} / ${model} ×${u.quantity}${loc ? ` → ${loc}` : ''}`;
  }
  return `${one(u.category)} / ${model} / ${one(u.serial)} / ${one(u.assetId)} → ${one(u.location)}`;
}

/** 1대 글의 기기 줄들 */
function singleUnitLines(u: ReceivingMessageUnit): string[] {
  const model = modelLabel(u.brand, u.model) || EMPTY_MARK;
  if (isConsumableCategory(u.category)) {
    const loc = oneLine(u.location);
    return [`품목 : ${one(u.category)}`, `모델명 : ${model}`, `수량 : ${u.quantity}`, ...(loc ? [`위치 : ${loc}`] : [])];
  }
  return [
    `품목 : ${one(u.category)}`,
    `모델명 : ${model}`,
    `시리얼 : ${one(u.serial)}`,
    `자산번호 : ${one(u.assetId)}`,
    `위치 : ${one(u.location)}`,
  ];
}

const UNITS_HEAD = (n: number) => `기기 : ${n}대 (품목 / 모델명 / 시리얼 / 자산번호 → 위치)`;

type Group = { kind: string; vendor: string; units: ReceivingMessageUnit[] };

/** 구분·업체 묶음(처음 나온 순서, 줄 순서 그대로) */
function groupUnits(units: readonly ReceivingMessageUnit[]): Group[] {
  const groups: Group[] = [];
  const byKey = new Map<string, Group>();
  for (const u of units) {
    const kind = kindLabel(u.kind);
    const vendor = cleanFreeText(u.vendor);
    const key = `${kind}\u0000${vendor}`;
    let g = byKey.get(key);
    if (!g) {
      g = { kind, vendor, units: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    g.units.push(u);
  }
  return groups;
}

/**
 * 카톡 글(§2 글 모양 + T5).
 *
 * 구분·업체가 하나:
 *   [IT 입고 보고] 12/2(수)
 *   구분 : 구매입고
 *   업체 : OO상사                      ← 업체가 비면 줄 없음
 *   구매요청 : 홍길동 · 11/28(토)       ← 구매입고 + 요청 쌍이 하나일 때만
 *   품목 / 모델명 / 시리얼 / 자산번호 / 위치 (1대)  또는  기기 : 3대 (…) + 번호 줄(쌍이 둘 이상이면 줄 끝 '(요청 홍길동 11/28)')
 *   작성자 : 홍길동
 *   특이사항 : …                        ← 있을 때만
 *   (빈 줄) 📷 사진 n장 모아보기: / 주소  ← 사진 0장이면 없음
 * 구분·업체가 둘 이상: 구분·업체 줄 대신 `기기 : n대 (…)` 아래 묶음 머리줄 `■ 구매입고 · OO상사 (2대) · 요청 홍길동 11/28` + 번호 줄(번호는 이어서).
 */
export function buildReceivingMessage(input: ReceivingMessageInput): string {
  const units = input.units;
  const groups = groupUnits(units);
  const lines: string[] = [`[IT 입고 보고] ${reportDateLabel(input.date)}`];

  if (groups.length === 1) {
    const g = groups[0];
    const req = requestMode(g.units, input.date);
    lines.push(`구분 : ${g.kind}`);
    if (g.vendor) lines.push(`업체 : ${g.vendor}`);
    if (req.head) lines.push(`구매요청 : ${headRequestLabel(req.head)}`);
    if (units.length === 1) {
      lines.push(...singleUnitLines(units[0]));
    } else {
      lines.push(UNITS_HEAD(units.length));
      g.units.forEach((u, i) => {
        const r = req.perLine ? requestOf(u, input.date) : null;
        lines.push(`${i + 1}) ${unitLine(u)}${r ? ` (요청 ${shortRequestLabel(r)})` : ''}`);
      });
    }
  } else {
    lines.push(UNITS_HEAD(units.length));
    let n = 0;
    for (const g of groups) {
      const req = requestMode(g.units, input.date);
      lines.push(
        `■ ${g.kind}${g.vendor ? ` · ${g.vendor}` : ''} (${g.units.length}대)${req.head ? ` · 요청 ${shortRequestLabel(req.head)}` : ''}`,
      );
      for (const u of g.units) {
        n += 1;
        const r = req.perLine ? requestOf(u, input.date) : null;
        lines.push(`${n}) ${unitLine(u)}${r ? ` (요청 ${shortRequestLabel(r)})` : ''}`);
      }
    }
  }

  lines.push(`작성자 : ${cleanFreeText(input.author) || EMPTY_MARK}`);
  const note = cleanFreeText(input.note);
  if (note) lines.push(`특이사항 : ${note}`);
  const photos = Number.isFinite(input.photoCount) && input.photoCount > 0 ? Math.trunc(input.photoCount) : 0;
  if (photos > 0) lines.push('', `📷 사진 ${photos}장 모아보기:`, input.albumUrl);
  return lines.join('\n');
}

// ── 카톡 상태 · 앨범 제목 ──────────────────────────────────────

/** 카톡 상태(types.ts ReceivingKakaoState) — 줄의 sent_at·kakao_error 로만 */
export function receivingKakaoState(r: { sentAt: string | null; kakaoError: string }): ReceivingKakaoState {
  if (r.sentAt) return r.kakaoError ? 'uncertain' : 'sent';
  return r.kakaoError ? 'failed' : 'pending';
}

/** 앨범 제목(§2) — 업체가 하나면 'OO상사 · 입고 보고(3대)', 아니면 '입고 보고(4대)'. 요청자 없음(T7) */
export function receivingAlbumTitle(vendors: readonly unknown[]): string {
  const names = new Set(vendors.map(cleanFreeText).filter(Boolean));
  const label = `입고 보고${vendors.length ? `(${vendors.length}대)` : ''}`;
  return names.size === 1 ? `${[...names][0]} · ${label}` : label;
}
