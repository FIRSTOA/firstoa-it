/**
 * IT 운영 보고서 — 오른쪽 편집 창 두 곳(관리 자산 변동 현황 · 고객 맞춤 IT 개선 제안)의 규칙(순수 — 서버 저장과 화면이 같이 씀).
 * 사용자 2026-12-17 "월간 IT 운영 보고서 수정 기능 추가": 자동값과 손으로 적은 값을 구분 · 손으로 고치면 사유 · 수정자·때·앞뒤 값 이력 · 승인은 따로.
 * - 값·사유·이력은 모두 manual(담당자 칸 jsonb) 안 — 표·SQL 을 안 바꿈. 이력은 서버가 저장된 값과 견줘 만듦(화면이 보낸 이력은 안 받음).
 * - 본문 [수정 저장]은 이 칸들을 안 건드림(keepSections) → 사유 없이 바뀌는 길이 없음.
 */
import { assetDiffCalc, assetMoveNow, assetsNow, diffText, fmtNum, proposalsOf } from './paperText';
import {
  OPS_ASSET_KEYS,
  OPS_CHANGE_VALUE_MAX,
  OPS_COUNT_MAX,
  OPS_PRICE_QUOTE,
  OPS_PROPOSALS_MAX,
  OPS_REASON_MAX,
  OPS_SECTION_KEYS,
  type OpsAssetEdits,
  type OpsAssetKey,
  type OpsAssetMeta,
  type OpsAuto,
  type OpsChange,
  type OpsManual,
  type OpsProposal,
  type OpsProposalEdits,
} from './types';

export type SectionResult = { ok: true; manual: OpsManual; changed: number } | { ok: false; error: string };

const cut = (s: string, max: number): string => (Array.from(s).length > max ? `${Array.from(s).slice(0, max - 1).join('')}…` : s);
const oneLine = (v: unknown, max: number): string => (typeof v === 'string' ? cut(v.replace(/\s+/g, ' ').trim(), max) : '');

/** 편집 창이 맡은 칸은 from 의 것 그대로, 나머지는 target(본문 [수정 저장] · 화면의 쓰던 글에 새 값 맞추기) */
export function keepSections(target: OpsManual, from: OpsManual): OpsManual {
  const out: OpsManual = { ...target };
  for (const k of OPS_SECTION_KEYS) {
    if (from[k] === undefined) delete out[k];
    else Object.assign(out, { [k]: from[k] });
  }
  return out;
}

export function withChanges(m: OpsManual, add: OpsChange[]): OpsManual {
  return add.length ? { ...m, changes: [...(m.changes ?? []), ...add] } : m;
}

// ───────── 관리 자산 변동 현황 ─────────

export type AssetRow = {
  key: OpsAssetKey;
  /** 자동 집계(못 세면 null → '확인 필요') · 담당자가 적은 값(없으면 null) · 보고서에 나가는 값 */
  auto: number | null;
  own: number | null;
  shown: number | null;
  meta: OpsAssetMeta | null;
};

/** 앞 기간 대비의 '자동' = 지금 나가는 현재 등록 자산(또는 신규·회수)으로 계산한 값 */
export function assetAutoOf(key: OpsAssetKey, a: OpsAuto, m: OpsManual): number | null {
  if (key === 'assetTotal') return a.assets.state === 'ok' ? a.assets.total : null;
  if (key === 'assetNew') return a.assetMove?.added ?? null;
  if (key === 'assetOut') return a.assetMove?.removed ?? null;
  return assetDiffCalc(a, m);
}

export function assetRows(a: OpsAuto, m: OpsManual): AssetRow[] {
  return OPS_ASSET_KEYS.map((key) => {
    const auto = assetAutoOf(key, a, m);
    const v = m[key];
    const own = typeof v === 'number' ? v : null;
    return { key, auto, own, shown: own ?? auto, meta: own != null ? (m.assetMeta?.[key] ?? null) : null };
  });
}

/** 네 칸의 숫자 글자 — 대비는 부호까지(+3대 · 변동 없음) */
export function assetText(key: OpsAssetKey, v: number | null): string {
  if (v == null) return '확인 필요';
  return key === 'assetDiff' ? diffText(v) : `${fmtNum(v)}대`;
}

/** 네 칸이 서로 안 맞으면 알림 글(없으면 '') — 앞 기간 대수 + 신규 − 회수 = 현재, 현재 − 앞 기간 = 대비 */
export function assetMismatch(a: OpsAuto, m: OpsManual): string {
  const now = assetsNow(a, m).total;
  const mv = assetMoveNow(a, m);
  const net = mv.added != null && mv.removed != null ? mv.added - mv.removed : null;
  const diff = typeof m.assetDiff === 'number' ? m.assetDiff : assetDiffCalc(a, m);
  if (net != null && diff != null && net !== diff) return `신규 − 회수(${diffText(net)})와 대비(${diffText(diff)})가 달라요`;
  if (a.assetsPrev && now != null && diff != null && now - a.assetsPrev.total !== diff) return `현재 대수로 계산하면 ${diffText(now - a.assetsPrev.total)}인데 대비가 ${diffText(diff)}로 적혀 있어요`;
  return '';
}

function assetValueOk(key: OpsAssetKey, v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= OPS_COUNT_MAX && (key === 'assetDiff' || v >= 0);
}

/** 자산 칸 고치기 — 손으로 적으면 사유 필수, 자동값으로 되돌리기(value null)는 사유 없어도 됨. 바뀐 칸마다 이력 한 줄 */
export function applyAssets(a: OpsAuto, m: OpsManual, edits: OpsAssetEdits, by: string, at: string): SectionResult {
  const next: OpsManual = { ...m, assetMeta: { ...(m.assetMeta ?? {}) } };
  const log: OpsChange[] = [];
  const meta = next.assetMeta!;
  for (const key of OPS_ASSET_KEYS) {
    const e = edits[key];
    if (!e) continue;
    const before = m[key];
    const had = typeof before === 'number';
    const reason = oneLine(e.reason, OPS_REASON_MAX);
    // 앞 값 = 고치기 직전에 보고서에 나가던 값. 대비는 같이 고친 칸이 바꾸기 전 기준(m)
    const from = `${assetText(key, had ? before : assetAutoOf(key, a, m))}${had ? '(수동)' : '(자동)'}`;
    if (e.value === null) {
      if (!had) continue;
      delete next[key];
      delete meta[key];
      log.push({ at, by, part: 'asset', on: key, field: 'value', from, to: '자동 집계로', ...(reason ? { why: reason } : {}) });
      continue;
    }
    if (!assetValueOk(key, e.value)) return { ok: false, error: '수량은 정수로 적어 주세요(전월 대비만 음수를 쓸 수 있어요)' };
    if (Array.from(reason).length < 2) return { ok: false, error: '수량을 손으로 고칠 때는 사유를 적어 주세요(이력에 남아요)' };
    if (had && before === e.value && meta[key]?.reason === reason) continue;
    next[key] = e.value;
    meta[key] = { by, at, reason, auto: assetAutoOf(key, a, key === 'assetDiff' ? next : m) };
    log.push({ at, by, part: 'asset', on: key, field: 'value', from, to: `${assetText(key, e.value)}(수동)`, why: reason });
  }
  if (!Object.keys(meta).length) delete next.assetMeta;
  return { ok: true, manual: withChanges(next, log), changed: log.length };
}

// ───────── 고객 맞춤 IT 개선 제안 ─────────

/** 편집 창에서 고치는 글 칸(승인·금액 말고) */
export const PROPOSAL_TEXT_FIELDS = ['title', 'reason', 'problem', 'offer', 'effect'] as const;

const textOfField = (p: OpsProposal, f: (typeof PROPOSAL_TEXT_FIELDS)[number]): string => (p[f] ?? '').trim();
const refText = (p: OpsProposal): string => (p.priceRef ? `${p.price}(가격표)` : p.price);
const sameRef = (a: OpsProposal, b: OpsProposal): boolean => a.priceRef?.name === b.priceRef?.name && a.priceRef?.price === b.priceRef?.price;

/** 글·금액이 같은가(승인은 안 봄) */
export function sameProposalText(a: OpsProposal, b: OpsProposal): boolean {
  return PROPOSAL_TEXT_FIELDS.every((f) => textOfField(a, f) === textOfField(b, f)) && a.price.trim() === b.price.trim() && sameRef(a, b);
}

/** 금액을 손으로 바꿨나 — 가격표에서 고른 값이면 아님. 새 상품은 '별도 견적'에서 바꾼 것으로 봄 */
export function needsPriceReason(before: OpsProposal | undefined, after: OpsProposal): boolean {
  if (after.priceRef) return false;
  return after.price.trim() !== (before ? before.price.trim() : OPS_PRICE_QUOTE);
}

/**
 * 제안 고치기 — 저장된 목록(없으면 자동 후보)에 바뀐 상품만 덮어씀. upserts 는 이미 글자 수를 다듬은 것(store.cleanProposal).
 * 바뀐 칸마다 이력 한 줄, 승인·승인 취소도 따로 한 줄. 손으로 바꾼 금액은 사유 필수.
 */
export function applyProposals(a: OpsAuto, m: OpsManual, edits: OpsProposalEdits, by: string, at: string): SectionResult {
  const reset = edits.reset === true && !!m.proposals;
  const base: OpsManual = reset ? { ...m, proposals: undefined, proposalsOk: undefined } : m;
  const log: OpsChange[] = [];
  const put = (on: string, field: string, from: string, to: string, why = '') => log.push({ at, by, part: 'proposal', on: cut(on, 40), field, from: cut(from, OPS_CHANGE_VALUE_MAX), to: cut(to, OPS_CHANGE_VALUE_MAX), ...(why ? { why } : {}) });
  if (reset) put('추천 상품 목록', 'reset', proposalsOf(a, m).map((p) => p.title).join(', '), '처음 후보로');

  let list = proposalsOf(a, base).map((p) => ({ ...p }));
  for (const id of new Set(edits.removed)) {
    const p = list.find((x) => x.id === id);
    if (!p) continue; // 그 사이 다른 곳에서 이미 뺌
    list = list.filter((x) => x !== p);
    put(p.title, 'remove', p.ok ? '승인한 상품' : '승인 전 상품', '뺌');
  }
  for (const u of edits.upserts) {
    const why = oneLine(u.priceWhy, OPS_REASON_MAX);
    const { priceWhy: _why, okBy: _by, okAt: _at, ...after } = u;
    if (!after.title.trim()) return { ok: false, error: '추천 상품명을 적어 주세요' };
    if (!after.price.trim()) after.price = OPS_PRICE_QUOTE;
    const i = list.findIndex((x) => x.id === after.id);
    const before = i >= 0 ? list[i] : undefined;
    if (needsPriceReason(before, after) && Array.from(why).length < 2) return { ok: false, error: `'${after.title}'의 금액을 손으로 바꾼 사유를 적어 주세요(이력에 남아요)` };
    const textSame = !!before && sameProposalText(before, after);
    if (!before) {
      put(after.title, 'add', '', '더함');
      if (after.price !== OPS_PRICE_QUOTE) put(after.title, 'price', OPS_PRICE_QUOTE, refText(after), why);
    } else {
      for (const f of PROPOSAL_TEXT_FIELDS) if (textOfField(before, f) !== textOfField(after, f)) put(after.title, f, textOfField(before, f), textOfField(after, f));
      if (before.price.trim() !== after.price.trim() || !sameRef(before, after)) put(after.title, 'price', refText(before), refText(after), why);
    }
    const was = before?.ok === true;
    const ok = after.ok === true;
    if (was !== ok) put(after.title, 'ok', was ? '승인함' : '승인 전', ok ? '승인함' : '승인 취소');
    const saved: OpsProposal = { ...after };
    delete saved.ok;
    if (ok) {
      // 승인한 사람·때 — 글이 바뀐 채 승인돼 있으면 이번에 저장한 사람이 다시 승인한 것
      const keep = was && textSame;
      Object.assign(saved, { ok: true, okBy: keep ? before?.okBy : by, okAt: keep ? before?.okAt : at });
    }
    if (i >= 0) list[i] = saved;
    else list.push(saved);
  }
  if (list.length > OPS_PROPOSALS_MAX) return { ok: false, error: `추천 상품은 ${OPS_PROPOSALS_MAX}개까지예요 — 하나를 빼고 저장해 주세요` };
  if (!log.length) return { ok: true, manual: m, changed: 0 };
  const next: OpsManual = { ...base, proposals: list };
  delete next.proposalsOk;
  // 되돌리기만 했으면 저장하지 않고 다시 자동 후보를 따름
  if (reset && log.length === 1) delete next.proposals;
  return { ok: true, manual: withChanges(next, log), changed: log.length };
}

// ───────── 가격표(소모품 가격표) ─────────

/** 시트 판매단가 글자('₩ 14,520') → 14520. 숫자만 있는 값이 아니면 null */
export function wonOf(s: string): number | null {
  const m = /^[₩￦\\\s]*([\d,]+)\s*원?$/.exec(String(s ?? '').trim());
  const n = m ? Number(m[1].replace(/,/g, '')) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** 가격표 한 줄의 이름 — 겹치는 글자는 한 번만 */
export function priceNameOf(parts: readonly string[]): string {
  const out: string[] = [];
  for (const p of parts.map((x) => oneLine(x, 60))) if (p && !out.some((y) => y.includes(p))) out.push(p);
  return cut(out.join(' '), 120);
}

export function wonText(n: number): string {
  return `${fmtNum(n)}원`;
}

// ───────── 이력 ─────────

/** DB 칸 검사(manual 글자 수 40,000 — SQL 49 / 늘린 뒤 200,000 — 순서표 63)보다 작게 — 들여쓴 글자 수는 DB 가 세는 수보다 늘 큼 */
const MANUAL_CHARS_MAX = 39_000;
export const MANUAL_CHARS_BIG = 195_000;
const sizeOf = (m: OpsManual): number => JSON.stringify(m, null, 1).length;

/** 이력을 다 빼도 DB 칸 한도를 넘나 — 저장하기 전에 까닭을 말로 알림 */
export function manualTooBig(m: OpsManual, max = MANUAL_CHARS_MAX): boolean {
  return sizeOf({ ...m, changes: undefined }) > max;
}

/** 자리가 모자라면 오래된 이력부터 뺌(지운 수는 changesCut 에 — 안 넘으면 받은 것 그대로). 누가 언제 어느 칸을 저장했는지는 기록 표(it_ops_report_events)에 그대로 남음 */
export function fitChanges(m: OpsManual, max = MANUAL_CHARS_MAX): OpsManual {
  if (sizeOf(m) <= max) return m;
  const list = [...(m.changes ?? [])];
  let gone = m.changesCut ?? 0;
  let out = { ...m };
  while (list.length && sizeOf(out) > max) {
    list.shift();
    gone += 1;
    out = { ...m, changes: [...list], changesCut: gone };
  }
  return out;
}
