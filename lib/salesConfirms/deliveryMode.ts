/**
 * 직송 판정(4-0, F28) — 순수(import 없음, 화면·서버 둘 다 씀).
 * 영업 웹앱 lib/statusRow.ts `statusDeliverer`(현황표 '납품담당')와 같은 규칙:
 *  위탁사(consign)가 없으면 직송 아님(퍼스트가 준비). 있으면 위탁·직송 칸(shipType)이 있을 때 '직송' 여부,
 *  그 칸이 비면 앞머리글(head)에 '직송'이 들어 있는지.
 */
export interface DeliveryModeInput {
  consign?: unknown;
  shipType?: unknown;
  head?: unknown;
}

// ── 택배·퀵 · 누가 가는지(★·위탁) — 설계 docs/tasks/2026-12-10-delivery-mode-badges.md §4 (타입은 팀장이 먼저, 함수는 개발실) ──

/** 출고 준비 일정에 저장한 "누가 가는지" — '' = 기본값(제목 ★)대로 · ours = 우리가 감 · consignor = 상대방(위탁사·매입처)이 감 */
export type ConsignPrep = '' | 'ours' | 'consignor';

/** 저장값 + 누가·언제(it_prep_events consign_prep·_by·_at). columnMissing = SQL 블록 W 전(단추 잠금, 기본값대로) */
export interface ConsignPrepState {
  value: ConsignPrep;
  by: string;
  at: string | null;
  columnMissing?: boolean;
}

/** 한 건(일정 제목 또는 확인서)에서 읽은 배송 단서 — 순수 판정 결과, 연락처·주소 원문 없음 */
export interface DeliveryHints {
  /** 제목 맨 앞 ★(U+2605, 준비 태그 뗀 뒤 첫 글자) — 기본값 "상대방이 감"의 근거 */
  leadStar: boolean;
  leadStarFrom: 'event' | 'salesTitle' | 'consign' | 'head' | null;
  /** 위탁(위탁사 칸·구분 칸 위탁·★ 건의 위탁사 자리) */
  consign: boolean;
  consignName: string;
  /** 직송(기존 isDirectShip 그대로) */
  direct: boolean;
  parcel: '택배' | '퀵' | null;
  parcelFrom: 'head' | 'title' | 'special' | 'address' | 'place' | null;
  /** 앞머리글(80자 자름, 없으면 '') */
  head: string;
}

/** 누가 가는지 최종 — 저장값 우선, 없으면 ★ 기본값 */
export interface WhoGoes {
  who: 'ours' | 'consignor';
  from: 'saved' | 'star' | 'default';
  /** 단추를 보일 건(★ 또는 위탁, 직송 아님) */
  askable: boolean;
  /** 준비할 숫자에서 뺄 건 = askable && who === 'consignor' */
  notOurs: boolean;
}

const s = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** 위탁사(매입처) 이름 — 없으면 '' */
export function consignOf(d: DeliveryModeInput | null | undefined): string {
  return s(d?.consign).trim();
}

/** 직송이면 true(영업 statusDeliverer 의 direct 와 같음) */
export function isDirectShip(d: DeliveryModeInput | null | undefined): boolean {
  if (!consignOf(d)) return false;
  const ship = s(d?.shipType); // 영업은 trim 없이 truthy 로 비교 — 그대로
  return ship ? ship === '직송' : /직송/.test(s(d?.head));
}

/**
 * 위탁·직송 세 칸이 payload 어디에 있어도 읽음 — doc 안(교체·유지보수·소프트웨어, 납품도 doc 이 있으면) 먼저, 없으면 맨 위.
 * 칸마다 따로 고르지 않고 "consign 이 있는 쪽" 한 곳만 씀(두 곳 값이 섞이지 않게).
 */
export function deliveryModeFromPayload(payload: unknown): { directShip: boolean; consignName: string } {
  const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
  const top = obj(payload);
  const doc = obj(top?.doc);
  const src = consignOf(doc) ? doc : top;
  return { directShip: isDirectShip(src), consignName: consignOf(src) };
}

// ───────────────────────── 택배·퀵 · ★ · 위탁 판정(2026-12-10 — 설계 §4·DM2~DM4·DM12~DM15) ─────────────────────────
// 화면·서버 공용(이 파일은 import 없음 — Node 로 바로 돌려 봄). 로그 없음(업체 메모라).

const STAR = '★'; // U+2605 하나만(⭐ U+2B50 · ☆ U+2606 · 제목 중간 ★ 는 아님 — DM2)

/**
 * 제목 앞 준비 태그("홍길동완료 ", "김철수준비중 " — 우리·백오피스 담당자 태그) — DM2 의 `^(?:\S+?(?:완료|준비중|오버홀)\s+)+`.
 * 이름 자리에 '/'·별은 못 오게 좁힘: 태그 없는 제목의 첫 토막("★IT/…/설치완료 …")을 통째로 태그로 떼어 ★ 를 놓치지 않게.
 * (lib/shipmentPrep.ts 상호 읽기 규칙 3 의 사본과 같이 고칠 것)
 */
const PREP_TAGS = /^(?:[^\s/★☆⭐]+?(?:완료|준비중|오버홀)\s+)+/;

/** 제목 앞 공백·준비 태그를 뗀 것 */
export function stripPrepTags(title: unknown): string {
  return s(title).replace(/^\s+/, '').replace(PREP_TAGS, '').replace(/^\s+/, '');
}

/** 제목 맨 앞 ★(DM2) — 준비 태그·앞 공백을 뗀 뒤 첫 글자가 ★(U+2605) */
export function titleLeadStar(title: string): boolean {
  return stripPrepTags(title).startsWith(STAR);
}

/**
 * 출고 일정 제목의 구분 칸 — lib/shipmentPrep.ts KIND_SEG 사본(상호 읽기 parseEventTitle 과 같은 자리 — DM13). 같이 고칠 것.
 * 위탁 구분 칸 = 그 앞에 '위탁'이 붙은 꼴(위탁납품·위탁철수…).
 */
const EVENT_KIND_SEG = /(납품|교체|철수|회수)(\([^)]*\))?\s*$/;
const EVENT_CONSIGN_KIND = /위탁(?:납품|교체|철수|회수)(?:\([^)]*\))?\s*$/;
/**
 * 앞머리글 끝 찾기용 구분 칸 — lib/salesConfirms/prepLinkRules.ts KIND_SEG 사본(+ 칸 끝 공백 허용). 같이 고칠 것.
 * m[1] = 구분 앞 글자 한 개(앞머리글과 구분 사이 '-' 등) 또는 ''(칸 맨 앞).
 */
const HEAD_KIND_SEG = /(^|[^가-힣A-Za-z])(?:위탁)?(?:판매납품|납품|교체|철수|회수|이전|유지보수)(?:\([^)]*\))?\s*$/;
const IT_SLASH = /(^|[^A-Za-z])IT\s*\//;

/** 앞머리글 최대 글자 수(DM15) */
export const DELIVERY_HEAD_MAX = 80;

function clipHead(v: string): string {
  const t = v.trim();
  const chars = [...t];
  return chars.length > DELIVERY_HEAD_MAX ? `${chars.slice(0, DELIVERY_HEAD_MAX - 1).join('')}…` : t;
}

/** 앞머리글 맨 앞 ★·⭐(+ 이모지 꼬리) 뗌 */
const stripLeadMarks = (v: string): string => v.replace(/^[\s★⭐️]+/, '');

/**
 * 일정 제목의 앞머리글(DM15) — 태그·맨 앞 ★⭐ 뗀 뒤 `IT/` 또는 구분 칸 앞까지, 끝 '-' 뗌, 80자(넘으면 …). 없으면 ''.
 * 예) "홍길동완료 목요일까지 택배 발송-IT/납품(현장)/…" → "목요일까지 택배 발송" · "★OO텍 위탁-IT/납품…" → "OO텍 위탁"
 */
export function headOfEventTitle(title: string): string {
  const t = stripLeadMarks(stripPrepTags(title));
  let end = -1;
  const it = IT_SLASH.exec(t);
  if (it) end = it.index + it[1].length;
  let off = 0;
  for (const part of t.split('/')) {
    const m = HEAD_KIND_SEG.exec(part);
    if (m) {
      const pos = off + m.index + m[1].length;
      if (end < 0 || pos < end) end = pos;
      break;
    }
    off += part.length + 1;
  }
  if (end <= 0) return '';
  return clipHead(t.slice(0, end).replace(/[\s-]+$/, ''));
}

/** 택배·퀵 낱말 바로 뒤(4글자 안)에 이게 있으면 아님(DM14) */
const PARCEL_NEG = ['불가', 'X', 'x', '안 ', '아님', '금지', '말고'];

/** 글 안의 택배·퀵(앞에서부터 처음 맞는 것) — "택배발송"처럼 붙여 써도 됨, "택배 불가"는 아님 */
export function parcelIn(text: unknown): '택배' | '퀵' | null {
  const t = s(text);
  if (!t) return null;
  for (const m of t.matchAll(/택배|퀵/g)) {
    const end = (m.index ?? 0) + m[0].length;
    const negated = PARCEL_NEG.some((w) => {
      const i = t.indexOf(w, end);
      return i >= 0 && i - end < 4;
    });
    if (!negated) return m[0] as '택배' | '퀵';
  }
  return null;
}

/**
 * 일정 제목만으로 배송 단서(DM2·DM4·DM13·DM14·DM15).
 *   위탁 = 구분 칸이 '위탁…' 이거나, 맨 앞 ★ 이고 구분 칸 다음이 '퍼스트'가 아님(그 자리가 위탁사 — 영업 confTitle 의 who()).
 *   직송 = 위탁이고 앞머리글에 '직송'(isDirectShip 과 같은 꼴 — 출고 준비 리스트엔 '직송' 낱말 일정이 원래 안 들어옴).
 *   택배·퀵 = 앞머리글 → 제목 전체(태그 뗌). 메모는 안 봄.
 */
export function eventDeliveryHints(title: string): DeliveryHints {
  const raw = s(title);
  const t = stripPrepTags(raw);
  const leadStar = t.startsWith(STAR);
  const parts = raw.split('/').map((p) => p.trim());
  const k = parts.findIndex((p) => EVENT_KIND_SEG.test(p));
  let consign = false;
  let consignName = '';
  if (k >= 0) {
    const next = parts[k + 1] ?? '';
    const byKind = EVENT_CONSIGN_KIND.test(parts[k]);
    consign = byKind || (leadStar && !!next && next !== '퍼스트');
    if (consign && next && next !== '퍼스트') consignName = next;
  }
  const head = headOfEventTitle(raw);
  const direct = isDirectShip({ consign: consign ? consignName || '위탁' : '', head });
  const fromHead = parcelIn(head);
  const parcel = fromHead ?? parcelIn(t);
  return {
    leadStar,
    leadStarFrom: leadStar ? 'event' : null,
    consign,
    consignName,
    direct,
    parcel,
    parcelFrom: parcel ? (fromHead ? 'head' : 'title') : null,
    head,
  };
}

/** 확인서 한 건의 배송 단서 입력(영업 원문 칸 — 서버가 payload 에서 필요한 칸만 읽어 넘김) */
export interface ConfirmDeliveryInput extends DeliveryModeInput {
  /** 손 제목(영업 doc.title 또는 title — 비면 영업이 칸으로 제목을 만듦: 위탁사가 있으면 ★) */
  title?: unknown;
  /** 특이사항(① special) */
  special?: unknown;
  /** 주소(① address) */
  address?: unknown;
  /** 품목 설치장소·요청사항(① items[].place) */
  places?: readonly unknown[] | null;
  /** 확인서 구분(① type) — 유지보수(PC유지보수 포함, 소프트웨어 아님)면 위탁사 칸을 안 봄(영업 titleSvc 규칙) */
  kind?: unknown;
}

const isObjRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * payload(또는 서버가 칸만 읽어 만든 같은 모양 {consign,shipType,head,title, doc:{…}}) → 확인서 입력.
 * 위탁·직송 칸은 deliveryModeFromPayload 와 같은 고르기(doc 에 위탁사가 있으면 doc, 아니면 맨 위 — 직송 결과 그대로).
 * 앞머리글은 위탁사가 있는 쪽이면 그 쪽 것(직송 판정과 같은 값), 위탁사가 없으면 doc → 맨 위 중 있는 것(교체·유지보수는 doc 안에만 있음).
 * 손 제목도 doc → 맨 위.
 */
export function deliveryInputFromPayload(payload: unknown): ConfirmDeliveryInput {
  const top = isObjRec(payload) ? payload : null;
  const doc = isObjRec(top?.doc) ? (top!.doc as Record<string, unknown>) : null;
  const src = consignOf(doc) ? doc : top;
  const pick = (k: string) => s(doc?.[k]).trim() || s(top?.[k]).trim();
  return {
    consign: src?.consign,
    shipType: src?.shipType,
    head: consignOf(src) ? src?.head : pick('head'),
    title: pick('title'),
  };
}

/**
 * 확인서 하나의 배송 단서(DM12 영업 쪽 기본값 · DM13 · DM14 · DM15).
 *   ★ = 손 제목이 있으면 그 맨 앞 ★ 만(영업이 실제로 쓰는 제목) → 없으면 위탁사 칸 있음(유지보수 제외) → 없으면 앞머리글이 ★ 로 시작.
 *   위탁 = 위탁사 칸(유지보수 제외) 또는 손 제목의 위탁 자리. 직송 = isDirectShip 그대로.
 *   택배·퀵 = 앞머리글 → 손 제목 → 특이사항 → 주소 → 품목 요청사항, 처음 찾은 곳.
 */
export function confirmDeliveryHints(input: ConfirmDeliveryInput): DeliveryHints {
  const kind = s(input.kind);
  const maint = /유지보수/.test(kind) && !/소프트웨어/.test(kind);
  const fieldConsign = maint ? '' : consignOf(input);
  const direct = isDirectShip(input);
  const handTitle = s(input.title).trim();
  const fromTitle = handTitle ? eventDeliveryHints(handTitle) : null;
  const headRaw = s(input.head).trim();

  let leadStarFrom: DeliveryHints['leadStarFrom'] = null;
  if (handTitle) {
    if (titleLeadStar(handTitle)) leadStarFrom = 'salesTitle';
  } else if (fieldConsign) leadStarFrom = 'consign';
  else if (headRaw.startsWith(STAR)) leadStarFrom = 'head';
  const leadStar = leadStarFrom !== null;

  const consignName = fieldConsign || fromTitle?.consignName || '';
  const consign = !!fieldConsign || !!fromTitle?.consign;
  const head = clipHead(stripLeadMarks(headRaw));

  const sources: [NonNullable<DeliveryHints['parcelFrom']>, unknown][] = [
    ['head', headRaw],
    ['title', handTitle],
    ['special', input.special],
    ['address', input.address],
    ...(input.places ?? []).map((p): ['place', unknown] => ['place', p]),
  ];
  let parcel: DeliveryHints['parcel'] = null;
  let parcelFrom: DeliveryHints['parcelFrom'] = null;
  for (const [from, text] of sources) {
    const p = parcelIn(text);
    if (p) {
      parcel = p;
      parcelFrom = from;
      break;
    }
  }
  return { leadStar, leadStarFrom, consign, consignName, direct, parcel, parcelFrom, head };
}

/**
 * DM12 — 확인서가 출고 준비 일정과 **저장 연결**돼 있으면 ★ 만 그 일정 제목 기준으로(위탁·직송·택배·앞머리글은 확인서 그대로).
 * eventTitle 이 null/undefined(연결 없음·일정 줄 못 찾음)이면 그대로.
 */
export function withLinkedEventTitle(h: DeliveryHints, eventTitle: string | null | undefined): DeliveryHints {
  if (eventTitle === null || eventTitle === undefined) return h;
  const star = titleLeadStar(eventTitle);
  return { ...h, leadStar: star, leadStarFrom: star ? 'event' : null };
}

/** 저장값 문자열 → ConsignPrep(모르는 값은 '' = 기본값) */
export function toConsignPrep(v: unknown): ConsignPrep {
  return v === 'ours' || v === 'consignor' ? v : '';
}

/**
 * 누가 가는지(DM3·DM4). 단추를 보일 건(askable) = (★ 또는 위탁) 이고 직송 아님 — 아니면 저장값을 무시하고 늘 우리.
 * askable 이면 저장값('ours'·'consignor')이 기본값보다 우선, 저장값이 '' 면 ★ → 상대방 · ★ 없음 → 우리.
 */
export function whoGoes(h: DeliveryHints, saved: ConsignPrep | null | undefined): WhoGoes {
  const askable = (h.leadStar || h.consign) && !h.direct;
  if (!askable) return { who: 'ours', from: 'default', askable: false, notOurs: false };
  const v = toConsignPrep(saved);
  const [who, from]: [WhoGoes['who'], WhoGoes['from']] = v ? [v, 'saved'] : h.leadStar ? ['consignor', 'star'] : ['ours', 'default'];
  return { who, from, askable, notOurs: who === 'consignor' };
}

/** 저장값이 없는 일정(줄 없음·SQL 전)의 상태 */
export const EMPTY_CONSIGN_PREP: ConsignPrepState = { value: '', by: '', at: null };

/** it_prep_events 줄(consign_prep·_by·_at) → 상태. columnMissing = SQL 블록 W 전 */
export function consignPrepOf(row: unknown, columnMissing = false): ConsignPrepState {
  const r = isObjRec(row) ? row : {};
  const state: ConsignPrepState = {
    value: columnMissing ? '' : toConsignPrep(r.consign_prep),
    by: columnMissing ? '' : s(r.consign_prep_by).trim().slice(0, 40),
    at: !columnMissing && typeof r.consign_prep_at === 'string' && r.consign_prep_at ? r.consign_prep_at : null,
  };
  return columnMissing ? { ...state, columnMissing: true } : state;
}

/**
 * SQL 블록 W(it_prep_events consign_prep 칸들) 전인지 — DM7: code 42703(칸 없음)·PGRST204(스키마에 칸 없음) **이면서** 문구에 consign_prep 이 있을 때만.
 * 권한 오류(42501) 등은 '없음'으로 보지 않음.
 */
export function isMissingConsignPrepColumn(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code !== '42703' && e.code !== 'PGRST204') return false;
  return /consign_prep/.test(e.message ?? '');
}
