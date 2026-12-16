/**
 * 오버홀 기기 목록 — 줄 치우기(숨기기) 규칙(순수 — 실행 import 없음. 화면·서버·Node 시험이 같이 읽음).
 * 설계 docs/tasks/2026-12-16-overhaul-list-dismiss.md §3(되살아나는 규칙 R1~R5) · §4-1(칸·모양).
 *
 * 무엇인가(쉬운 말): ③ `오버홀 기기 목록`의 줄을 **목록에서만** 치웁니다. 오버홀 기록·IT재고·구글시트·
 * 영업웹 기기 상세에는 **한 글자도 안 바뀝니다** — 기록을 없애는 [취소](voided_at)와는 전혀 다른 뜻입니다.
 *
 * 담는 곳 = it_overhaul_specs.list_hidden jsonb(SQL 순서표 56번 = 블록 F). 칩마다 쪽지 하나:
 *   { "specDiff": { "at": ISO시각, "by": 사람, "why": 까닭 칩, "key": 그때 본 상태 지문 } }
 *   · 칩 열쇠는 place · specDiff · check **셋만**, 쪽지 안 열쇠는 at · by · why · key **넷만**(그 밖은 DB 검사 23514).
 *   · 쪽지를 지울 때는 **열쇠째** 빼기 — `{ "place": null }` 을 넣으면 23514.
 *
 * 되살아나는 규칙(기한 없음 — 사용자 결정 2026-12-16):
 *   R1 새 오버홀 기록이 들어오면 저절로 다시 뜸(새 줄은 list_hidden 이 비어 있음 — 구조로 보장)
 *   R2 같은 날 기록을 덮어 저장하면 이 칸을 같이 비움(store.replaceOverhaulRecord)
 *   R3 **치운 까닭이 달라지면 다시 뜸** — 아래 hiddenKeyOf 지문이 지금 값과 다르면 숨김을 무시
 *   R4 칩마다 따로 숨김(위치 적기에서 치워도 그 뒤 '확인 필요'가 생기면 거기엔 보임)
 *   R5 사람이 `다시 보이기`를 누르면 그 칩 쪽지만 지움
 *
 * ※ 지문(key)은 **60자로 자릅니다** — 안 자르면 칩 셋일 때 list_hidden 전체가 1,000자를 넘어 23514 가 납니다.
 */

/** 칩 열쇠 셋(DB 검사 it_overhaul_specs_list_hidden_shape 의 글자와 같아야 함) */
export const OVERHAUL_HIDE_KINDS = ['place', 'specDiff', 'check'] as const;
export type OverhaulHideKind = (typeof OVERHAUL_HIDE_KINDS)[number];

export function isOverhaulHideKind(v: unknown): v is OverhaulHideKind {
  return typeof v === 'string' && (OVERHAUL_HIDE_KINDS as readonly string[]).includes(v);
}

/** 지문은 60자까지(§4-1 — 1,000자 울타리를 넘지 않게) */
export const OVERHAUL_HIDE_KEY_MAX = 60;
/** 치운 사람 이름(기록 created_by 와 같은 길이) */
export const OVERHAUL_HIDE_BY_MAX = 40;
/** 저절로 붙는 까닭 칩 글자 */
export const OVERHAUL_HIDE_WHY_MAX = 40;
/** 한 번에 치우기·되돌리기 할 수 있는 줄 수(서버가 다시 자름) */
export const OVERHAUL_HIDE_BATCH_MAX = 40;

/** 칩마다 저절로 붙는 까닭(사용자 결정 — 까닭을 안 적어도 바로 치워짐) */
export const OVERHAUL_HIDE_WHY: Record<OverhaulHideKind, string> = {
  place: '지금 안 할래요',
  specDiff: '그대로 둘래요',
  check: '확인했어요',
};

/** 줄마다 보이는 치우기 단추 글자(속은 한 길 — 까닭만 다름) */
export const OVERHAUL_HIDE_BUTTON: Record<OverhaulHideKind, string> = OVERHAUL_HIDE_WHY;

/** 칩 이름(숨긴 목록에서 "어느 칩" 칸) */
export const OVERHAUL_HIDE_LABEL: Record<OverhaulHideKind, string> = {
  place: '위치 적기',
  specDiff: '사양 다름',
  check: '확인 필요',
};

/** 치웠다는 쪽지 한 장(DB 모양 그대로 — 열쇠는 at·by·why·key 넷만) */
export type OverhaulHideNote = {
  /** 치운 때(ISO 글자 — DB 검사가 "반드시 있는 글자"로 봄) */
  at: string;
  /** 치운 사람(로그인 이름 → 화면 이름 → '') */
  by?: string;
  /** 저절로 붙는 까닭 칩 */
  why?: string;
  /** 치울 때 본 상태 지문(hiddenKeyOf) — 지금 지문과 다르면 숨김을 무시(R3) */
  key?: string;
};

/** 기록 한 줄의 쪽지 모음(칩 → 쪽지). {} = 아무것도 안 치움 */
export type OverhaulHidden = Partial<Record<OverhaulHideKind, OverhaulHideNote>>;

/** 지문 재료 — 판정(judge.ts)이 이미 들고 있는 값만(시트·DB 를 더 읽지 않음) */
export type OverhaulHideKeySource = {
  /** 위치 적기 — 지금 위치 상태(상품화준비중·수리중·미정 …) */
  locationStatus: string;
  /** 사양 다름 — 앱 기록 6조각 */
  specLabel: string;
  /** 사양 다름 — IT재고 B 사양 */
  stockSpecLabel: string;
  /** 확인 필요 — 이유 글 */
  checkReasons: readonly string[];
};

/** 지문 안에서 토막을 가르는 보이지 않는 글자(jsonb 가 못 받는 것은 \u0000 하나뿐) */
const SEP = '\u0001';

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** 지문 글자 다듬기 — \u0000 만 빼고(SEP 는 살림) 60자로 자름 */
export function hideKeyText(v: unknown): string {
  return String(typeof v === 'string' ? v : '')
    .replace(/\u0000/g, '')
    .slice(0, OVERHAUL_HIDE_KEY_MAX);
}

/** 사람 이름·까닭 글자 다듬기(보이지 않는 글자 지움) */
export function hideFieldText(v: unknown, max: number): string {
  return (typeof v === 'string' ? v : '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * 그 칩을 치운 "까닭 지문"(R3) — 지금 값으로 만든 글자.
 *  place    지금 위치 상태(오버홀대기 → 수리중처럼 바뀌면 다시 뜸)
 *  specDiff 앱 기록 사양 + IT재고 B 사양(둘 중 하나라도 바뀌면 다시 뜸)
 *  check    확인 필요 이유를 이은 글자(이유가 늘거나 바뀌면 다시 뜸)
 */
export function hiddenKeyOf(kind: OverhaulHideKind, src: OverhaulHideKeySource): string {
  if (kind === 'place') return hideKeyText(text(src?.locationStatus));
  if (kind === 'specDiff') return hideKeyText(`${text(src?.specLabel)}${SEP}${text(src?.stockSpecLabel)}`);
  return hideKeyText((src?.checkReasons ?? []).map((t) => text(t)).join(SEP));
}

/** 지금도 치워 둔 상태인가 — 쪽지가 있고, 그때 본 지문이 지금 지문과 **글자 그대로** 같을 때만(R3) */
export function isHiddenNow(note: OverhaulHideNote | undefined, nowKey: string): boolean {
  if (!note || !text(note.at)) return false;
  return (note.key ?? '') === nowKey;
}

/** 새 쪽지 만들기 — 값은 전부 다듬어 담음(undefined 칸은 넣지 않음 → DB 검사 통과) */
export function makeHideNote(input: { at: string; by?: string; why?: string; key?: string }): OverhaulHideNote {
  const note: OverhaulHideNote = { at: hideFieldText(input.at, 40) || new Date(0).toISOString() };
  const by = hideFieldText(input.by, OVERHAUL_HIDE_BY_MAX);
  const why = hideFieldText(input.why, OVERHAUL_HIDE_WHY_MAX);
  const key = hideKeyText(input.key);
  if (by) note.by = by;
  if (why) note.why = why;
  if (key) note.key = key;
  return note;
}

/**
 * DB 에서 읽은 값 → 쪽지 모음(모르는 열쇠·모양이 다른 값은 버림).
 * DB 검사가 모양을 막지만, 칸이 없는 DB(SQL 56번 전)나 옛 값도 조용히 넘어가게 여기서 한 번 더 다듬음.
 */
export function readHidden(v: unknown): OverhaulHidden {
  const out: OverhaulHidden = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  const src = v as Record<string, unknown>;
  for (const kind of OVERHAUL_HIDE_KINDS) {
    const one = src[kind];
    if (!one || typeof one !== 'object' || Array.isArray(one)) continue;
    const o = one as Record<string, unknown>;
    const at = text(o.at);
    if (!at) continue;
    out[kind] = makeHideNote({ at, by: typeof o.by === 'string' ? o.by : '', why: typeof o.why === 'string' ? o.why : '', key: typeof o.key === 'string' ? o.key : '' });
  }
  return out;
}

/** 쪽지 하나 넣기·빼기(note null = 빼기 — **열쇠째** 빼므로 null 값이 들어가지 않음) */
export function withHideNote(hidden: OverhaulHidden, kind: OverhaulHideKind, note: OverhaulHideNote | null): OverhaulHidden {
  const next: OverhaulHidden = {};
  for (const k of OVERHAUL_HIDE_KINDS) {
    if (k === kind) continue;
    const cur = hidden?.[k];
    if (cur) next[k] = cur;
  }
  if (note) next[kind] = note;
  return next;
}
