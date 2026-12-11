/**
 * ITAS 🤖 AI 안내 — 결과 모양·검사·복사 글(순수 — aiConfig·rules.maskPhones 만 import, 화면·서버 공용).
 * 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md §4-2·§4-4 · N6~N8·N12·N16 · QA5(cheap 묶음 1,000자).
 *  - validateGuide: AI 가 준 JSON(구조화 출력이어도 서버가 다시 검사) → 통과한 것만 저장. 화면은 글자로만 그림.
 *  - readStoredGuide: DB 에서 읽은 output 도 같은 검사를 다시 거침(표에 이상한 값이 있어도 화면이 안 깨지게).
 *  - 근거 번호(refs)가 비면 general(일반 안내) — AI 가 준 표시는 안 믿고 서버가 정함(N8).
 * Node 로 바로 돌려 볼 수 있게 import 는 순수 파일만.
 */
import { ITAS_AI_CASES_MAX, ITAS_AI_CHEAP_TEXT_MAX, ITAS_AI_COST_HINTS, ITAS_AI_COST_UNKNOWN } from './aiConfig';
import { maskPhones } from './rules';

export type GuideChannel = 'remote' | 'parcel' | 'visit';
export type GuidePayer = 'first' | 'customer' | 'check';
export type GuideNowItem = { title: string; steps: string[]; refs: number[]; general: boolean };
export type GuideCheapItem = GuideNowItem & { channel: GuideChannel; cost: string; payer: GuidePayer; payerWhy: string };
/** 근거 번호 ↔ 우리 접수(화면 링크용 — AI 에는 안 감) */
export type GuideCase = { n: number; ticketId: string; date: string; result: string };
export type ItasGuide = { v: 1; now: GuideNowItem[]; cheap: GuideCheapItem[]; caution: string; cases: GuideCase[] };

// ── 읽기·부르기 결과 모양(계약 §4-2 — lib/itas/ai.ts 가 같은 이름으로 다시 내보냄).
//    여기 두는 까닭: 'use client' 화면은 ai.ts(server-only·SDK)를 import 하면 안 되므로(qa 7) 타입은 순수 파일에서 가져감.
export type ItasGuideView = { runId: number; at: string; by: string; model: string; guide: ItasGuide; stale: boolean };
export type ItasGuideUsage = { today: number; dayLimit: number; ticketToday: number; ticketLimit: number };
export type ItasGuideState =
  | { ok: true; enabled: boolean; latest: ItasGuideView | null; usage: ItasGuideUsage; running: boolean }
  | { ok: false; code: 'no_table' | 'db_error' | 'not_found'; error: string };
export type ItasGuideFailCode =
  | 'off'
  | 'no_table'
  | 'not_found'
  | 'merged'
  | 'no_name'
  | 'limit_day'
  | 'limit_ticket'
  | 'busy'
  | 'timeout'
  | 'overloaded'
  | 'api_error'
  | 'refusal'
  | 'too_long'
  | 'bad_json'
  | 'bad_shape'
  | 'db_error';
export type ItasGuideRunResult =
  | { ok: true; view: ItasGuideView; usage: ItasGuideUsage; notes: string[] }
  | { ok: false; code: ItasGuideFailCode; error: string; usage?: ItasGuideUsage; redirectTo?: string };

/** 칸 한도(§4-4) — 글자 수는 코드 포인트 기준 */
export const GUIDE_LIMITS = { title: 40, step: 120, steps: 5, refs: 3, cost: 40, payerWhy: 60, caution: 120, items: 3 } as const;
/** 제목이 이보다 길면 그 항목을 버림(41~120 은 자르고 "…") */
const TITLE_DROP_OVER = 120;
/** AI 가 너무 많이 줘도 앞에서 이만큼만 살펴봄 */
const RAW_SCAN = 10;
const RAW_STEP_SCAN = 30;
/** 저장 output(JSON, UTF-8 바이트) 한도 — DB 검사 32KB 보다 좁게(§4-4 전체) */
export const GUIDE_OUTPUT_MAX_BYTES = 16_000;
const HANDLED_MAX = 300;

/** output_config.format 에 그대로(지원 키만 — type·properties·required·additionalProperties·enum·items. 길이·개수는 프롬프트 + validateGuide) */
export const GUIDE_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['now', 'cheap', 'caution'],
  properties: {
    now: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'steps', 'refs'],
        properties: {
          title: { type: 'string' },
          steps: { type: 'array', items: { type: 'string' } },
          refs: { type: 'array', items: { type: 'integer' } },
        },
      },
    },
    cheap: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'steps', 'refs', 'channel', 'cost', 'payer', 'payerWhy'],
        properties: {
          title: { type: 'string' },
          steps: { type: 'array', items: { type: 'string' } },
          refs: { type: 'array', items: { type: 'integer' } },
          channel: { type: 'string', enum: ['remote', 'parcel', 'visit'] },
          cost: { type: 'string' },
          payer: { type: 'string', enum: ['first', 'customer', 'check'] },
          payerWhy: { type: 'string' },
        },
      },
    },
    caution: { type: 'string' },
  },
};

const CHANNEL_ORDER: readonly GuideChannel[] = ['remote', 'parcel', 'visit'];
function hintLabel(ch: GuideChannel): string {
  return ITAS_AI_COST_HINTS.find((h) => h.channel === ch)?.label ?? ch;
}
/** 채널 배지 글자(비용 기준표 label 과 같음) */
export const CHANNEL_LABEL: Record<GuideChannel, string> = {
  remote: hintLabel('remote'),
  parcel: hintLabel('parcel'),
  visit: hintLabel('visit'),
};
export const PAYER_LABEL: Record<GuidePayer, string> = { first: '퍼스트', customer: '고객', check: '확인 필요' };

// ───────── 글 정리(N16) ─────────

// 제어문자·폭 없는 글자·글 방향 바꾸는 글자(줄바꿈·탭은 아래에서 공백으로)
const CTRL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
const URL_RE = /(?:https?:\/\/|www\.)\S+/gi;

/** 한 줄 글 정리: 제어문자 지움 → 주소(URL) "(주소 생략)" → 전화 꼴 가림 → 공백 한 칸 → 앞뒤 공백 */
function cleanLine(v: unknown): string {
  if (typeof v !== 'string') return '';
  return maskPhones(v.replace(CTRL_RE, '').replace(URL_RE, '(주소 생략)'))
    .replace(/\s+/g, ' ')
    .trim();
}
const lenOf = (s: string): number => Array.from(s).length;
/** max 글자(코드 포인트)를 넘으면 max-1 글자 + "…" */
function cut(s: string, max: number): string {
  const cs = Array.from(s);
  return cs.length > max ? `${cs.slice(0, max - 1).join('').trimEnd()}…` : s;
}
/** 줄 앞 번호·글머리("1) ", "(2) ", "3. ", "① ", "- ", "• ")를 뗌 — 화면·복사 글이 번호를 다시 붙이므로. "2.4GHz" 같은 글은 안 건드림 */
function stripLead(s: string): string {
  return s.replace(/^(?:\(?\d{1,2}\)\s*|\d{1,2}\.\s+|[①-⑳•·▶►*-]\s*)/, '').trim();
}
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function clampCount(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(ITAS_AI_CASES_MAX, Math.floor(n))) : 0;
}

function cleanBase(o: Record<string, unknown>, caseCount: number, strip: boolean): GuideNowItem | null {
  let title = cleanLine(o.title);
  const tl = lenOf(title);
  if (tl === 0 || tl > TITLE_DROP_OVER) return null;
  if (tl > GUIDE_LIMITS.title) title = cut(title, GUIDE_LIMITS.title);
  const steps: string[] = [];
  if (Array.isArray(o.steps)) {
    for (const s of o.steps.slice(0, RAW_STEP_SCAN)) {
      const line0 = cleanLine(s);
      const line = cut(strip ? stripLead(line0) : line0, GUIDE_LIMITS.step);
      if (line) steps.push(line);
      if (steps.length >= GUIDE_LIMITS.steps) break;
    }
  }
  if (steps.length === 0) return null;
  const refs: number[] = [];
  if (Array.isArray(o.refs)) {
    for (const r of o.refs.slice(0, RAW_STEP_SCAN)) {
      if (typeof r === 'number' && Number.isInteger(r) && r >= 1 && r <= caseCount && !refs.includes(r)) refs.push(r);
      if (refs.length >= GUIDE_LIMITS.refs) break;
    }
  }
  return { title, steps, refs, general: refs.length === 0 };
}

function cleanCheap(o: Record<string, unknown>, caseCount: number, strip: boolean): GuideCheapItem | null {
  const ch = o.channel;
  if (ch !== 'remote' && ch !== 'parcel' && ch !== 'visit') return null;
  const base = cleanBase(o, caseCount, strip);
  if (!base) return null;
  const cost = cut(cleanLine(o.cost), GUIDE_LIMITS.cost) || ITAS_AI_COST_UNKNOWN;
  const payer: GuidePayer = o.payer === 'first' || o.payer === 'customer' || o.payer === 'check' ? o.payer : 'check';
  const payerWhy = cut(cleanLine(o.payerWhy), GUIDE_LIMITS.payerWhy);
  return { ...base, channel: ch, cost, payer, payerWhy };
}

function pickItems<T>(raw: unknown[], clean: (o: Record<string, unknown>) => T | null): T[] {
  const out: T[] = [];
  for (const x of raw.slice(0, RAW_SCAN)) {
    if (!isObj(x)) continue;
    const it = clean(x);
    if (it) out.push(it);
    if (out.length >= GUIDE_LIMITS.items) break;
  }
  return out;
}

/** cheap 묶음 글자 수(제목 + 순서 + 비용 — QA5) */
export function cheapTextLength(items: readonly GuideCheapItem[]): number {
  return items.reduce((n, it) => n + itemTextLength(it), 0);
}
function itemTextLength(it: GuideCheapItem): number {
  return lenOf(it.title) + it.steps.reduce((m, s) => m + lenOf(s), 0) + lenOf(it.cost);
}

/** QA5 — 묶음이 ITAS_AI_CHEAP_TEXT_MAX 를 넘으면 가장 긴 항목의 마지막 순서 줄부터 뺌(항목마다 1줄은 남김) */
function fitCheapText(items: GuideCheapItem[]): { items: GuideCheapItem[]; trimmed: boolean } {
  const out = items.map((it) => ({ ...it, steps: [...it.steps] }));
  let total = cheapTextLength(out);
  let trimmed = false;
  while (total > ITAS_AI_CHEAP_TEXT_MAX) {
    let best = -1;
    let bestLen = -1;
    out.forEach((it, i) => {
      if (it.steps.length <= 1) return;
      const l = itemTextLength(it);
      if (l > bestLen) {
        best = i;
        bestLen = l;
      }
    });
    if (best < 0) break; // 항목마다 1줄뿐(최대 3 × 200자 = 600) — 여기 올 일 없음
    const removed = out[best].steps.pop() ?? '';
    total -= lenOf(removed);
    trimmed = true;
  }
  return { items: out, trimmed };
}

/** remote → parcel → visit 순(같은 채널은 AI 순서 그대로 — 안정 정렬) */
function sortByChannel(items: GuideCheapItem[]): GuideCheapItem[] {
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => CHANNEL_ORDER.indexOf(a.it.channel) - CHANNEL_ORDER.indexOf(b.it.channel) || a.i - b.i)
    .map((x) => x.it);
}

type ValidOk = { ok: true; now: GuideNowItem[]; cheap: GuideCheapItem[]; caution: string; notes: string[] };
type ValidBad = { ok: false; code: 'bad_shape' };

function validateCore(raw: unknown, caseCount: number, strip: boolean): ValidOk | ValidBad {
  if (!isObj(raw) || !Array.isArray(raw.now) || !Array.isArray(raw.cheap)) return { ok: false, code: 'bad_shape' };
  const cc = clampCount(caseCount);
  const now = pickItems(raw.now, (o) => cleanBase(o, cc, strip));
  const picked = pickItems(raw.cheap, (o) => cleanCheap(o, cc, strip));
  if (now.length === 0 && picked.length === 0) return { ok: false, code: 'bad_shape' };
  const fit = fitCheapText(sortByChannel(picked));
  const caution = cut(cleanLine(raw.caution), GUIDE_LIMITS.caution);
  const notes: string[] = [];
  if (now.length < GUIDE_LIMITS.items) notes.push(`now_${now.length}_only`);
  if (fit.items.length < GUIDE_LIMITS.items) notes.push(`cheap_${fit.items.length}_only`);
  if (fit.trimmed) notes.push('cheap_trimmed');
  return { ok: true, now, cheap: fit.items, caution, notes };
}

/**
 * AI 응답(JSON.parse 한 값) 검사·정리(§4-4). caseCount = 보낸 지난 접수 수(refs 는 1~caseCount 만).
 * notes: 'now_2_only'·'cheap_1_only'(AI 가 n가지만 줬어요) · 'cheap_trimmed'(QA5 1,000자에 맞춰 뒤 순서 줄을 뺌).
 */
export function validateGuide(raw: unknown, caseCount: number): ValidOk | ValidBad {
  return validateCore(raw, caseCount, true);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function cleanCases(v: unknown): GuideCase[] {
  if (!Array.isArray(v)) return [];
  const out: GuideCase[] = [];
  for (const x of v.slice(0, ITAS_AI_CASES_MAX * 2)) {
    if (!isObj(x)) continue;
    const n = x.n;
    const id = typeof x.ticketId === 'string' ? x.ticketId.toLowerCase() : '';
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > ITAS_AI_CASES_MAX || !UUID_RE.test(id)) continue;
    if (out.some((c) => c.n === n)) continue;
    const date = typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : '';
    out.push({ n, ticketId: id, date, result: cut(cleanLine(x.result), 20) });
  }
  return out.sort((a, b) => a.n - b.n);
}

/** 저장할 output 만들기 — JSON 이 GUIDE_OUTPUT_MAX_BYTES 이상이면 null(→ bad_shape) */
export function buildGuideOutput(v: { now: GuideNowItem[]; cheap: GuideCheapItem[]; caution: string }, cases: readonly GuideCase[]): ItasGuide | null {
  const g: ItasGuide = { v: 1, now: v.now, cheap: v.cheap, caution: v.caution, cases: cleanCases(cases) };
  return guideBytes(g) < GUIDE_OUTPUT_MAX_BYTES ? g : null;
}
export function guideBytes(g: unknown): number {
  return new TextEncoder().encode(JSON.stringify(g)).length;
}

/** DB 에서 읽은 output → 같은 검사를 다시(못 읽으면 null). refs 는 남아 있는 근거 번호만 */
export function readStoredGuide(raw: unknown): ItasGuide | null {
  if (!isObj(raw) || raw.v !== 1) return null;
  const cases = cleanCases(raw.cases);
  const maxN = cases.reduce((m, c) => Math.max(m, c.n), 0);
  const v = validateCore(raw, maxN, false);
  if (!v.ok) return null;
  const have = new Set(cases.map((c) => c.n));
  const fixRefs = <T extends GuideNowItem>(it: T): T => {
    const refs = it.refs.filter((r) => have.has(r));
    return { ...it, refs, general: refs.length === 0 };
  };
  return { v: 1, now: v.now.map(fixRefs), cheap: v.cheap.map(fixRefs), caution: v.caution, cases };
}

// ───────── 복사·넣기 글(N15) ─────────

/** [고객 안내 글 복사] — "제목\n1) …\n2) …" */
export function guideCopyText(item: GuideNowItem): string {
  return [item.title, ...item.steps.map((s, i) => `${i + 1}) ${s}`)].join('\n');
}

/** [3가지 모두 복사] — 방법마다 "1. 제목\n1) …", 사이에 빈 줄 */
export function guideCopyAll(items: readonly GuideNowItem[]): string {
  return items.map((it, i) => `${i + 1}. ${guideCopyText(it)}`).join('\n\n');
}

/** [처리내용에 넣기] — "[안내] 제목 — 1) … 2) …" 한 줄(≤300자). cheap 은 머리가 채널 이름("[원격·전화] …") */
export function guideHandledText(item: GuideNowItem | GuideCheapItem, kind: 'now' | 'cheap'): string {
  const head = kind === 'cheap' && 'channel' in item ? `[${CHANNEL_LABEL[item.channel] ?? '처리'}]` : '[안내]';
  const body = item.steps.map((s, i) => `${i + 1}) ${s}`).join(' ');
  return cut(`${head} ${item.title} — ${body}`, HANDLED_MAX);
}
