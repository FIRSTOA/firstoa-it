/**
 * IT 운영 보고서 — 상세 이력(기술지원 접수 · 관리 자산 내역)의 줄별 보정 규칙(순수 — 서버 저장·화면·PDF·목록이 같이 씀). 사용자 2026-12-17 "자동 취합 + 수동 보정".
 *   자동 취합 사본(auto) + 보정(manual.fixes) = **최종 값(finalOf)**. 카드·영역 표·완료/진행·저절로 만든 글·상세 이력·PDF·관리 목록이 모두 이 결과를 씀.
 * - 사본과 원본(ITAS·임대리스트)은 안 바꿈 — 제외도 보고서에서만 빠짐. 자동 취합을 다시 하면 사본만 새것이 되고 보정은 이름표(id)로 다시 얹힘.
 * - 다시 취합한 뒤 원본이 달라졌으면 issue: changed 고친 칸의 원본이 바뀜 · gone 원본이 사라짐 · twin 손으로 더한 것과 비슷한 줄이 자동으로 들어옴.
 *   담당자가 확인(keep 유지 · restore 원본 따름)하기 전에는 확정 못 함(query.setOpsStatus). 안 고친 칸은 원본을 그대로 따라감(followed — 알림만).
 * - 손으로 적은 네 칸(assetTotal …)은 이 위에 한 번 더 얹힘(sections.ts — 그 값이 맨 앞).
 */
import { areaLabelOf, repeatsOf, squash } from './aggregate';
import { areaOf } from './areas';
import { fmtNum } from './paperText';
import { withChanges, type SectionResult } from './sections';
import {
  OPS_AREA_KEYS,
  OPS_CHANGE_VALUE_MAX,
  OPS_COUNT_MAX,
  OPS_FIXES_MAX,
  OPS_LINE_ITEM_MAX,
  OPS_LINE_KINDS,
  OPS_LINE_MODEL_MAX,
  OPS_LINE_TEXT_MAX,
  OPS_PROPOSAL_TITLE_MAX,
  OPS_REASON_MAX,
  type OpsAreaKey,
  type OpsAuto,
  type OpsChange,
  type OpsFix,
  type OpsFixOp,
  type OpsLineField,
  type OpsLineKind,
  type OpsLineVals,
  type OpsManual,
  type OpsOutcome,
} from './types';

export const LINE_KIND_LABEL: Record<OpsLineKind, string> = { ticket: '기술지원', now: '현재 등록 자산', new: '신규 등록', out: '회수·폐기' };
export type OpsLineState = 'auto' | 'add' | 'edit' | 'drop';
export const LINE_STATE_LABEL: Record<OpsLineState, string> = { auto: '자동 취합', add: '수동 추가', edit: '수동 수정', drop: '수동 제외' };
export const LINE_FIELD_LABEL: Record<OpsLineField, string> = { date: '날짜', item: '품목', model: '모델', text: '내용', qty: '수량', outcome: '결과', area: '관리영역' };
export const OUTCOME_LABEL: Record<OpsOutcome, string> = { open: '진행 중', done: '완료', cancel: '취소' };

export type OpsLineIssue = { kind: 'changed'; fields: OpsLineField[] } | { kind: 'gone' } | { kind: 'twin'; id: string; label: string };

export type OpsLine = {
  /** '' = 예전에 저장한 사본의 줄(이름표가 없어 보정 못 함) */
  id: string;
  kind: OpsLineKind;
  state: OpsLineState;
  /** 보고서에 나가는 값(제외한 줄은 뺄 때의 값) · 지금 자동 취합된 값(손으로 더했거나 원본이 사라졌으면 null) */
  vals: OpsLineVals;
  src: OpsLineVals | null;
  /** 종이의 '결과' 글자(기술지원만 — 자동 줄은 ITAS 처리여부 그대로) */
  result: string;
  asset: string;
  fix: OpsFix | null;
  issue: OpsLineIssue | null;
  /** 안 고친 칸 중 원본이 바뀌어 따라간 것 */
  followed: OpsLineField[];
};
export type OpsFinal = {
  /** 보정을 반영한 숫자(counts·areas·assets·assetMove·byMonth·repeats). 줄은 이 안의 tickets·assetLines 가 아니라 **lines 를 볼 것** */
  auto: OpsAuto;
  lines: OpsLine[];
  /** 담당자가 확인해야 하는 줄 수 */
  issues: number;
};

type Raw = { id: string; kind: OpsLineKind; vals: OpsLineVals; result: string; asset: string };

/** 줄마다 이름표가 있는 사본인가(2026-12-17 전에 저장한 사본은 자동 집계를 다시 해야 보정할 수 있음) */
export function canFix(a: OpsAuto): boolean {
  return Array.isArray(a.assetLines);
}

function rawLines(a: OpsAuto): Raw[] {
  const tickets = a.tickets.map((t): Raw => ({ id: t.id ?? '', kind: 'ticket', vals: { date: t.date, item: t.item, model: t.model, text: t.summary, qty: 1, outcome: t.outcome, area: t.area }, result: t.result, asset: t.asset ?? '' }));
  return [...tickets, ...(a.assetLines ?? []).map((x): Raw => ({ id: x.id, kind: x.kind, vals: { date: '', item: x.item, model: x.model, text: '', qty: x.qty }, result: '', asset: '' }))];
}

// ───────── 칸 다듬기·확인 ─────────

function one(v: unknown, max: number): string {
  // eslint-disable-next-line no-control-regex
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim() : '';
  return Array.from(s).slice(0, max).join('').trim();
}
function isDay(s: string): boolean {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
  return !!d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 준 칸만 다듬어 돌려줌 — 못 쓰는 값(틀린 날짜·정수 아닌 수량)은 그 칸을 뺌 */
export function cleanVals(v: unknown, kind: OpsLineKind): Partial<OpsLineVals> {
  const x = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const out: Partial<OpsLineVals> = {};
  if (typeof x.date === 'string' && (x.date === '' || isDay(x.date))) out.date = x.date;
  if (typeof x.item === 'string') out.item = one(x.item, OPS_LINE_ITEM_MAX);
  if (typeof x.model === 'string') out.model = one(x.model, OPS_LINE_MODEL_MAX);
  if (typeof x.text === 'string') out.text = one(x.text, OPS_LINE_TEXT_MAX);
  if (typeof x.qty === 'number' && Number.isInteger(x.qty) && x.qty >= 1 && x.qty <= OPS_COUNT_MAX) out.qty = x.qty;
  if (kind === 'ticket') {
    if (x.outcome === 'open' || x.outcome === 'done' || x.outcome === 'cancel') out.outcome = x.outcome;
    if (x.area === 'etc' || OPS_AREA_KEYS.includes(x.area as OpsAreaKey)) out.area = x.area as OpsAreaKey | 'etc';
  }
  return out;
}

/** 줄 이름표 — 접수 = ITAS 접수 번호(32자) · 자산 묶음 = w·n·o 로 시작 · 손으로 더한 줄 = m 으로 시작 */
export const LINE_ID = /^[a-z0-9]{1,40}$/;

/** 저장된 보정 한 줄(모양이 안 맞으면 null) */
export function cleanFix(v: unknown, cleanName: (s: unknown) => string): OpsFix | null {
  const x = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const kind = x.kind as OpsLineKind;
  if (typeof x.id !== 'string' || !LINE_ID.test(x.id) || !OPS_LINE_KINDS.includes(kind) || (x.act !== 'add' && x.act !== 'edit' && x.act !== 'drop')) return null;
  if (typeof x.at !== 'string' || !Number.isFinite(Date.parse(x.at))) return null;
  const vals = cleanVals(x.vals, kind);
  const src = cleanVals(x.src, kind);
  if (x.act === 'add' ? vals.qty === undefined : src.qty === undefined || (x.act === 'edit' && !Object.keys(vals).length)) return null;
  return {
    id: x.id,
    kind,
    act: x.act,
    ...(x.act === 'drop' ? {} : { vals }),
    ...(x.act === 'add' ? {} : { src: { ...EMPTY, ...src } }),
    why: one(x.why, OPS_REASON_MAX),
    by: cleanName(x.by),
    at: x.at.slice(0, 40),
    ...(typeof x.twin === 'string' && LINE_ID.test(x.twin) ? { twin: x.twin } : {}),
  };
}

const EMPTY: OpsLineVals = { date: '', item: '', model: '', text: '', qty: 1 };
export const LINE_FIELDS: readonly OpsLineField[] = ['date', 'item', 'model', 'text', 'qty', 'outcome', 'area'];
/** 이 칸이 달라지면 제외를 다시 확인 — 결과·영역은 처리되면서 바뀌는 것이라 안 봄 */
const DROP_FIELDS: readonly OpsLineField[] = ['date', 'item', 'model', 'text', 'qty'];

/**
 * 적은 값의 잘못(없으면 null) — 고친 칸(touched)만 봄. 자동 줄에 원래 빈 칸이 있어도 다른 칸은 고칠 수 있게.
 * 날짜는 이 보고서 기간 안이어야 함(다른 달 보고서의 이력이 섞이지 않게) — 현재 등록 자산만 예외.
 */
export function lineProblem(kind: OpsLineKind, vals: Partial<OpsLineVals>, touched: readonly OpsLineField[], a: Pick<OpsAuto, 'from' | 'to'>, isNew: boolean): { field: OpsLineField; text: string } | null {
  for (const f of touched) {
    if (f === 'date') {
      if (vals.date === undefined) return { field: f, text: '날짜가 맞지 않아요' };
      if (!vals.date && (kind === 'ticket' || (isNew && kind !== 'now'))) return { field: f, text: '날짜를 적어 주세요' };
      if (vals.date && kind !== 'now' && (vals.date < a.from || vals.date > a.to)) return { field: f, text: `날짜를 이 보고서 기간(${a.from} ~ ${a.to}) 안으로 적어 주세요` };
    }
    if (f === 'item' && kind !== 'ticket' && !vals.item) return { field: f, text: '품목을 적어 주세요(예: 노트북)' };
    if (f === 'text' && kind === 'ticket' && !vals.text) return { field: f, text: '내용을 적어 주세요' };
    if (f === 'qty' && vals.qty === undefined) return { field: f, text: '수량은 1 이상의 정수로 적어 주세요(빼려면 [제외])' };
  }
  return null;
}

/** 새로 더할 때 확인하는 칸 */
export const ADD_FIELDS: readonly OpsLineField[] = ['date', 'item', 'text', 'qty'];

// ───────── 글자 ─────────

export function lineUnit(kind: OpsLineKind): string {
  return kind === 'ticket' ? '건' : '대';
}
export function fieldText(kind: OpsLineKind, f: OpsLineField, v: Partial<OpsLineVals> | null | undefined): string {
  const x = v?.[f];
  if (f === 'qty') return typeof x === 'number' ? `${fmtNum(x)}${lineUnit(kind)}` : '';
  if (f === 'outcome') return x ? OUTCOME_LABEL[x as OpsOutcome] : '';
  if (f === 'area') return x ? areaLabelOf(String(x)) : '';
  return String(x ?? '');
}
const cut = (s: string, max: number): string => (Array.from(s).length > max ? `${Array.from(s).slice(0, max - 1).join('')}…` : s);
/** 한 줄을 가리키는 짧은 이름(이력·안내) — '기술지원 11-05 데스크탑 PC가 느려요' */
export function lineName(kind: OpsLineKind, v: OpsLineVals): string {
  return cut([LINE_KIND_LABEL[kind], v.date.slice(5), v.item, kind === 'ticket' ? v.text || v.model : v.model || v.text].filter(Boolean).join(' '), OPS_PROPOSAL_TITLE_MAX);
}
function lineAll(kind: OpsLineKind, v: OpsLineVals): string {
  return cut([v.date, v.item, v.model, v.text, fieldText(kind, 'qty', v), fieldText(kind, 'outcome', v)].filter(Boolean).join(' · '), OPS_CHANGE_VALUE_MAX);
}

// ───────── 최종 값 ─────────

const has = (a: string, b: string): boolean => a === b || (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a)));
/** 같은 일을 두 번 적은 것일 수 있나 — 접수는 같은 날 + (내용이 겹침 또는 품목·모델이 같음), 자산은 품목·모델이 같음 */
function looksSame(kind: OpsLineKind, a: OpsLineVals, b: OpsLineVals): boolean {
  const same = squash(a.item) === squash(b.item) && squash(a.model) === squash(b.model);
  if (kind !== 'ticket') return same;
  return a.date === b.date && ((!!squash(a.text) && has(squash(a.text), squash(b.text))) || (same && !!squash(a.model)));
}

/** 지금 보고서에 나가는 줄 중 이 값과 같은 건일 수 있는 것(새로 더할 때 물어봄) */
export function twinOf(a: OpsAuto, fixes: readonly OpsFix[], kind: OpsLineKind, vals: Partial<OpsLineVals>): OpsLine | undefined {
  const v = { ...EMPTY, ...vals };
  return linesOf(a, fixes).find((x) => x.kind === kind && x.state !== 'drop' && (looksSame(kind, v, x.vals) || (!!x.src && looksSame(kind, v, x.src))));
}

const KIND_RANK: Record<OpsLineKind, number> = { ticket: 0, new: 1, out: 2, now: 3 };

function linesOf(a: OpsAuto, fixes: readonly OpsFix[]): OpsLine[] {
  const raws = rawLines(a);
  const fixOf = new Map(fixes.filter((f) => f.act !== 'add').map((f) => [f.id, f]));
  const out: OpsLine[] = [];
  for (const r of raws) {
    const f = r.id ? fixOf.get(r.id) : undefined;
    const base = { id: r.id, kind: r.kind, src: r.vals, asset: r.asset };
    if (!f) {
      out.push({ ...base, state: 'auto', vals: r.vals, result: r.result, fix: null, issue: null, followed: [] });
      continue;
    }
    const moved = (k: OpsLineField): boolean => f.src![k] !== r.vals[k];
    if (f.act === 'drop') {
      const fields = DROP_FIELDS.filter(moved);
      out.push({ ...base, state: 'drop', vals: r.vals, result: r.result, fix: f, issue: fields.length ? { kind: 'changed', fields } : null, followed: [] });
      continue;
    }
    const mine = LINE_FIELDS.filter((k) => f.vals![k] !== undefined);
    // 원본이 내가 고친 값과 같아졌으면 다툴 것이 없음
    const fields = mine.filter((k) => moved(k) && r.vals[k] !== f.vals![k]);
    const vals = { ...r.vals, ...f.vals };
    out.push({
      ...base,
      state: 'edit',
      vals,
      result: f.vals!.outcome && f.vals!.outcome !== r.vals.outcome ? OUTCOME_LABEL[f.vals!.outcome] : r.result,
      fix: f,
      issue: fields.length ? { kind: 'changed', fields } : null,
      followed: LINE_FIELDS.filter((k) => !mine.includes(k) && moved(k)),
    });
  }
  const live = new Set(raws.map((r) => r.id));
  for (const f of fixes) {
    if (f.act === 'add') {
      const vals = { ...EMPTY, ...f.vals };
      const twin = raws.find((r) => r.kind === f.kind && r.id !== f.twin && fixOf.get(r.id)?.act !== 'drop' && looksSame(f.kind, vals, r.vals));
      out.push({ id: f.id, kind: f.kind, state: 'add', vals, src: null, result: vals.outcome ? OUTCOME_LABEL[vals.outcome] : '', asset: '', fix: f, issue: twin ? { kind: 'twin', id: twin.id, label: lineName(twin.kind, twin.vals) } : null, followed: [] });
    } else if (!live.has(f.id)) {
      // 원본을 못 읽은 것(임대리스트 오류·앞 달 보고서 없음·줄이 너무 많아 못 담음)과 사라진 것은 다름 — 못 읽었으면 다투지 않고 보정만 남겨 둠
      const read = f.kind === 'ticket' ? a.ticketsMore === 0 : (f.kind === 'now' ? a.assets.state !== 'error' : a.assetMove !== null);
      const vals = { ...f.src!, ...(f.vals ?? {}) };
      out.push({ id: f.id, kind: f.kind, state: f.act, vals, src: null, result: vals.outcome ? OUTCOME_LABEL[vals.outcome] : '', asset: '', fix: f, issue: read && f.act === 'edit' ? { kind: 'gone' } : null, followed: [] });
    }
  }
  // 접수는 날짜 순(같은 날은 자동 취합 순서 뒤에 더한 것), 자산은 신규 → 회수 → 현재
  return out
    .map((x, i) => ({ x, i }))
    .sort((p, q) => KIND_RANK[p.x.kind] - KIND_RANK[q.x.kind] || (p.x.kind === 'ticket' ? p.x.vals.date.localeCompare(q.x.vals.date) : 0) || p.i - q.i)
    .map((p) => p.x);
}

const CAT_OF: Record<string, 'desktop' | 'laptop' | 'monitor'> = { 데스크탑: 'desktop', 노트북: 'laptop', 모니터: 'monitor' };
const floor0 = (n: number): number => Math.max(0, n);

/** 자동 취합 사본 + 보정 → 보고서에 나가는 숫자와 줄 */
export function finalOf(a: OpsAuto, m: OpsManual): OpsFinal {
  const fixes = m.fixes ?? [];
  const lines = linesOf(a, fixes);
  if (!fixes.length) return { auto: a, lines, issues: 0 };

  const counts = { ...a.counts };
  const areas = a.areas.map((x) => ({ ...x }));
  const byMonth = a.byMonth ? a.byMonth.map((x) => ({ ...x })) : null;
  let unclassified = a.unclassified;
  const ticket = (v: OpsLineVals, sign: 1 | -1): void => {
    const q = v.qty * sign;
    const o = v.outcome ?? 'done';
    counts.received += q;
    counts[o] += q;
    for (const row of [areas.find((x) => x.key === v.area), byMonth?.find((x) => x.month === v.date.slice(0, 7))]) {
      if (!row) continue;
      row.received += q;
      if (o !== 'cancel') row[o] += q;
    }
    if (!areas.some((x) => x.key === v.area)) unclassified += q;
  };
  /** 자산 갈래마다 늘고 준 대수 · 손으로 더한 줄만의 합 */
  const delta = { now: { total: 0, desktop: 0, laptop: 0, monitor: 0 }, new: 0, out: 0 };
  const added = { now: { total: 0, desktop: 0, laptop: 0, monitor: 0 }, new: null as number | null, out: null as number | null };
  const asset = (kind: 'now' | 'new' | 'out', v: OpsLineVals, sign: 1 | -1, isAdd: boolean): void => {
    const q = v.qty * sign;
    if (kind !== 'now') {
      delta[kind] += q;
      if (isAdd) added[kind] = (added[kind] ?? 0) + q;
      return;
    }
    const cat = CAT_OF[v.item];
    for (const to of isAdd ? [delta.now, added.now] : [delta.now]) {
      to.total += q;
      if (cat) to[cat] += q;
    }
  };
  for (const x of lines) {
    if (!x.fix) continue;
    const put = (v: OpsLineVals, sign: 1 | -1): void => (x.kind === 'ticket' ? ticket(v, sign) : asset(x.kind, v, sign, x.state === 'add'));
    if (x.src) put(x.src, -1);
    if (x.state !== 'drop' && (x.src || x.issue?.kind === 'gone' || x.state === 'add')) put(x.vals, 1);
  }
  for (const k of ['received', 'done', 'open', 'cancel'] as const) counts[k] = floor0(counts[k]);

  // 현재 등록 자산을 임대리스트에서 못 찾은 업체면 손으로 더한 줄의 합 — 잠시 못 읽은 것(error)이면 '확인 필요' 그대로(일부만 세어 틀린 수가 나가지 않게)
  let assets = a.assets;
  const base = assets.state === 'ok' ? assets : assets.state !== 'error' && added.now.total ? { state: 'ok' as const, via: 'hand' as const, readAt: assets.readAt, total: 0, desktop: 0, laptop: 0, monitor: 0 } : null;
  if (base) {
    const d = assets.state === 'ok' ? delta.now : added.now;
    assets = { ...base, total: floor0(base.total + d.total), desktop: floor0(base.desktop + d.desktop), laptop: floor0(base.laptop + d.laptop), monitor: floor0(base.monitor + d.monitor) };
  }
  let assetMove = a.assetMove;
  if (assetMove) {
    const { added: up, removed: down } = assetMove;
    assetMove = { added: up === null ? null : floor0(up + delta.new), removed: down === null ? null : floor0(down + delta.out) };
  } else if (a.assets.state !== 'error' && (added.new !== null || added.out !== null)) assetMove = { added: added.new, removed: added.out };

  const shown = lines.filter((x) => x.kind === 'ticket' && x.state !== 'drop');
  // 상세에 다 담긴 사본일 때만 반복 접수를 다시 셈(일부만 담겼으면 자동 취합 것 그대로)
  const repeats = canFix(a) && a.ticketsMore === 0 ? repeatsOf(shown.map((x) => ({ asset: x.asset, label: x.vals.model || x.vals.item, qty: x.vals.qty }))) : a.repeats;
  return { auto: { ...a, counts, areas, byMonth, unclassified: floor0(unclassified), assets, assetMove, repeats }, lines, issues: lines.filter((x) => x.issue).length };
}

export type LineCheck = {
  /** 자동 취합 숫자(카드에 들어가던 것 — 못 세면 null) · 상세에 담긴 줄의 합 · 한도를 넘어 줄로 못 담은 수 */
  auto: number | null;
  listed: number;
  more: number;
  /** 보정한 뒤 보고서에 나가는 숫자 · 그 상세 줄의 합 */
  final: number | null;
  shown: number;
};
/** 자동 취합 건수 ↔ 상세 이력 건수 비교(편집 창 머리) */
export function lineCheck(a: OpsAuto, fin: OpsFinal, kind: OpsLineKind): LineCheck {
  const pick = (x: OpsAuto): number | null => (kind === 'ticket' ? x.counts.received : kind === 'now' ? (x.assets.state === 'ok' ? x.assets.total : null) : kind === 'new' ? (x.assetMove?.added ?? null) : (x.assetMove?.removed ?? null));
  const sum = (list: { kind: OpsLineKind; vals: OpsLineVals }[]): number => list.filter((x) => x.kind === kind).reduce((n, x) => n + x.vals.qty, 0);
  const more = kind === 'ticket' ? a.ticketsMore : 0;
  return { auto: pick(a), listed: sum(rawLines(a)), more, final: pick(fin.auto), shown: sum(fin.lines.filter((x) => x.state !== 'drop')) + more };
}

// ───────── 보정 저장 ─────────

const OLD_AUTO = '이 보고서는 예전 방식으로 취합돼 줄마다 고칠 수 없어요 — [자동 집계 다시 하기]를 먼저 눌러 주세요';

/** 손으로 더한 줄의 관리영역을 안 골랐으면 내용으로 나눔(자동 취합과 같은 규칙) */
export function fillArea(v: Partial<OpsLineVals>): OpsAreaKey | 'etc' {
  return v.area ?? areaOf({ title: '', summary: v.text ?? '', item: v.item ?? '', model: v.model ?? '' });
}

/**
 * 보정 여럿을 한 번에 얹음 — 하나라도 잘못이면 아무것도 저장 안 함. 사유는 유지 확인(keep)·되돌리기(restore) 말고 모두 필수.
 * 바뀐 칸마다 이력 한 줄. 같은 추가를 두 번 보내도(다시 누름) 한 번만 들어감(id 가 같음).
 */
export function applyFixes(a: OpsAuto, m: OpsManual, ops: readonly OpsFixOp[], by: string, at: string): SectionResult {
  if (!canFix(a)) return { ok: false, error: OLD_AUTO };
  const raws = new Map(rawLines(a).map((r) => [r.id, r]));
  let fixes = [...(m.fixes ?? [])];
  const log: OpsChange[] = [];
  const no = (error: string): SectionResult => ({ ok: false, error });

  for (const o of ops) {
    const why = one(o.why, OPS_REASON_MAX);
    const put = (kind: OpsLineKind, v: OpsLineVals, field: string, from: string, to: string) => log.push({ at, by, part: 'line', on: lineName(kind, v), field, from: cut(from, OPS_CHANGE_VALUE_MAX), to: cut(to, OPS_CHANGE_VALUE_MAX), ...(why ? { why } : {}) });
    const set = (f: OpsFix): void => {
      const i = fixes.findIndex((x) => x.id === f.id);
      if (i < 0) fixes.push(f);
      else fixes[i] = f;
    };
    const needWhy = Array.from(why).length < 2;

    if (o.op === 'add') {
      if (fixes.some((x) => x.id === o.id)) continue;
      const vals: Partial<OpsLineVals> = { date: '', item: '', model: '', text: '', ...cleanVals(o.vals, o.kind) };
      if (o.kind === 'ticket') Object.assign(vals, { outcome: vals.outcome ?? 'done', area: fillArea(vals) });
      const bad = lineProblem(o.kind, vals, ADD_FIELDS, a, true);
      if (bad) return no(`추가할 이력 — ${bad.text}`);
      if (needWhy) return no('추가하는 사유를 2자 이상 적어 주세요(이력에 남아요)');
      const full = vals as OpsLineVals;
      const twin = twinOf(a, fixes, o.kind, full);
      if (twin && !o.twin) return no(`비슷한 이력이 이미 있어요(${lineName(twin.kind, twin.vals)}) — 같은 건이면 그 줄을 고치고, 다른 건이면 '다른 건이에요'에 체크해 주세요`);
      fixes.push({ id: o.id, kind: o.kind, act: 'add', vals: full, why, by, at, ...(twin ? { twin: twin.id } : {}) });
      put(o.kind, full, 'add', '', lineAll(o.kind, full));
      continue;
    }

    const line = linesOf(a, fixes).find((x) => x.id === o.id);
    const raw = raws.get(o.id);
    if (!line) {
      if (o.op === 'restore') continue; // 그 사이 다른 곳에서 이미 되돌림
      return no('그 사이 자동 취합에서 빠진 이력이 있어요 — 목록을 확인하고 다시 해 주세요');
    }
    const { kind, fix } = line;

    if (o.op === 'restore') {
      if (!fix) continue;
      fixes = fixes.filter((x) => x.id !== o.id);
      if (fix.act === 'add') put(kind, line.vals, 'remove', lineAll(kind, line.vals), '손으로 더한 이력을 뺌');
      else if (!raw) put(kind, line.vals, 'restore', lineAll(kind, line.vals), line.issue ? '원본이 없어 이력에서 빠짐' : '자동 취합 값으로');
      else put(kind, raw.vals, 'restore', fix.act === 'drop' ? '수동 제외' : LINE_FIELDS.filter((k) => fix.vals![k] !== undefined).map((k) => `${LINE_FIELD_LABEL[k]} ${fieldText(kind, k, fix.vals)}`).join(', '), `자동 취합 값으로(${lineAll(kind, raw.vals)})`);
      continue;
    }
    if (o.op === 'keep') {
      if (!fix || !line.issue) continue;
      if (line.issue.kind === 'twin') {
        set({ ...fix, twin: line.issue.id });
        put(kind, line.vals, 'keep', `비슷한 자동 이력: ${line.issue.label}`, '다른 건으로 확인하고 둘 다 둠');
      } else if (line.issue.kind === 'gone') {
        // 원본이 없어졌으니 손으로 더한 줄로 바꿔 둠(이름표를 새로 — 원본이 다시 생기면 '비슷한 이력'으로 알림)
        fixes = fixes.filter((x) => x.id !== o.id);
        fixes.push({ id: `m${o.id}`.slice(0, 40), kind, act: 'add', vals: line.vals, why: fix.why, by, at });
        put(kind, line.vals, 'keep', '원본이 자동 취합에서 사라짐', '수동 추가로 남김');
      } else {
        const { fields } = line.issue;
        put(kind, line.vals, 'keep', `원본 ${fields.map((k) => `${LINE_FIELD_LABEL[k]} ${fieldText(kind, k, fix.src) || '(빈칸)'} → ${fieldText(kind, k, raw!.vals) || '(빈칸)'}`).join(', ')}`, fix.act === 'drop' ? '제외 유지' : '보정 값 유지');
        set({ ...fix, src: raw!.vals });
      }
      continue;
    }
    if (needWhy) return no(`'${lineName(kind, line.vals)}' — ${o.op === 'drop' ? '제외' : '수정'} 사유를 2자 이상 적어 주세요(이력에 남아요)`);
    if (line.issue) return no(`'${lineName(kind, line.vals)}' — 자동 취합 원본이 바뀐 이력이에요. 먼저 [내 보정 유지]나 [원본 따르기]를 골라 주세요`);
    if (!raw && fix?.act !== 'add') return no(`'${lineName(kind, line.vals)}' — 지금 원본을 읽지 못한 이력이에요. [자동 집계 다시 하기] 뒤에 고쳐 주세요`);
    if (o.op === 'drop') {
      if (!raw) return no('손으로 더한 이력은 [추가 취소]로 빼 주세요');
      if (fix?.act === 'drop' && fix.why === why) continue;
      put(kind, line.vals, 'drop', lineAll(kind, line.vals), '보고서에서 제외(원본은 그대로)');
      set({ id: o.id, kind, act: 'drop', src: raw.vals, why, by, at });
      continue;
    }
    // edit
    if (fix?.act === 'drop') return no('제외한 이력은 먼저 [복원]한 뒤 고쳐 주세요');
    const patch = cleanVals(o.vals, kind);
    const before = line.vals;
    const wrong = (['date', 'qty'] as const).filter((k) => k in o.vals && patch[k] === undefined);
    const after: OpsLineVals = { ...before, ...patch };
    const touched = LINE_FIELDS.filter((k) => after[k] !== before[k]);
    const bad = lineProblem(kind, { ...after, ...(wrong.length ? { [wrong[0]]: undefined } : {}) }, [...new Set([...wrong, ...touched])], a, fix?.act === 'add');
    if (bad) return no(`'${lineName(kind, before)}' — ${bad.text}`);
    if (!touched.length) continue;
    for (const k of touched) put(kind, before, k, fieldText(kind, k, before), fieldText(kind, k, after));
    if (!raw) {
      set({ ...fix!, vals: after, why, by, at });
      continue;
    }
    const mine = LINE_FIELDS.filter((k) => after[k] !== raw.vals[k]);
    if (!mine.length) fixes = fixes.filter((x) => x.id !== o.id); // 원본과 같은 값으로 되돌려 적음
    else set({ id: o.id, kind, act: 'edit', vals: Object.fromEntries(mine.map((k) => [k, after[k]])) as Partial<OpsLineVals>, src: raw.vals, why, by, at });
  }
  if (fixes.length > OPS_FIXES_MAX) return no(`한 보고서에 손으로 보정할 수 있는 이력은 ${OPS_FIXES_MAX}개까지예요`);
  if (!log.length) return { ok: true, manual: m, changed: 0 };
  const next: OpsManual = { ...m, fixes };
  if (!fixes.length) delete next.fixes;
  return { ok: true, manual: withChanges(next, log), changed: log.length };
}
