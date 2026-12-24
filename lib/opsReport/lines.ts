/**
 * IT 운영 보고서 — 상세 이력(기술지원 접수 · 관리 자산 내역)의 줄별 보정 규칙(순수 — 서버 저장·화면·PDF·목록이 같이 씀). 사용자 2026-12-17 "자동 취합 + 수동 보정".
 *   자동 취합 사본(auto) + 보정(manual.fixes) = **최종 값(finalOf)**. 카드·영역 표·완료/진행·저절로 만든 글·상세 이력·PDF·관리 목록이 모두 이 결과를 씀.
 * - 사본과 원본(ITAS·임대리스트)은 안 바꿈 — 제외도 보고서에서만 빠짐. 자동 취합을 다시 하면 사본만 새것이 되고 보정은 이름표(id)로 다시 얹힘.
 * - 다시 취합한 뒤 원본이 달라졌으면 issue: changed 고친 칸의 원본이 바뀜 · gone 원본이 사라짐 · twin 손으로 더한 것과 비슷한 줄이 자동으로 들어옴.
 *   담당자가 확인(keep 유지 · restore 원본 따름)하기 전에는 확정 못 함(query.setOpsStatus). 안 고친 칸은 원본을 그대로 따라감(followed — 알림만).
 * - 손으로 적은 네 칸(assetTotal …)은 이 위에 한 번 더 얹힘(sections.ts — 그 값이 맨 앞).
 * - 2026-12-17 부터 자산도 한 대에 한 줄(이름표 x·y·z + works 줄 번호). 그 전 사본의 품목 묶음 보정(이름표 w·n·o)은 한 대씩 맞출 수 없어 숫자에 안 넣고 issue 'unit' 으로 보여 줌(담당자가 지움).
 */
import { areaLabelOf, repeatsOf, squash } from './aggregate';
import { areaOf } from './areas';
import { assetNoKey, HOW_LABEL, isResult, minText, NO_TIME, OPS_HOWS, OPS_RESULTS, supportNotes, supportSum, supportTime, type OpsHow, type OpsResultLabel, type SupportSum } from './detail';
import { fmtNum } from './paperText';
import { withChanges, type SectionResult } from './sections';
import {
  OPS_AREA_KEYS,
  OPS_CHANGE_VALUE_MAX,
  OPS_COUNT_MAX,
  OPS_FIXES_MAX,
  OPS_LINE_ACT_MAX,
  OPS_LINE_CODE_MAX,
  OPS_LINE_ITEM_MAX,
  OPS_LINE_KINDS,
  OPS_LINE_MIN_MAX,
  OPS_LINE_MODEL_MAX,
  OPS_LINE_PLACE_MAX,
  OPS_LINE_SN_MAX,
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
export const LINE_FIELD_LABEL: Record<OpsLineField, string> = {
  date: '날짜',
  code: '자산번호',
  item: '품목',
  maker: '제조사',
  model: '모델명',
  how: '지원 방식',
  remote: '원격 지원시간',
  visit: '방문 지원시간',
  work: '작업 시간',
  text: '내용',
  act: '실제 조치 내용',
  res: '처리 결과',
  outcome: '결과',
  area: '관리영역',
  qty: '수량',
  sn: '기기 S/N',
  place: '사용자·설치 위치',
  state: '관리 상태',
  branch: '지점',
};
/** 기술지원의 '내용' 은 장애 증상 */
export const fieldLabel = (kind: OpsLineKind, f: OpsLineField): string => (f === 'text' && kind === 'ticket' ? '장애 증상' : LINE_FIELD_LABEL[f]);
export const OUTCOME_LABEL: Record<OpsOutcome, OpsResultLabel> = { open: '진행 중', done: '완료', cancel: '취소' };

export type OpsLineIssue = { kind: 'changed'; fields: OpsLineField[] } | { kind: 'gone' } | { kind: 'twin'; id: string; label: string } | { kind: 'unit' };

export type OpsLine = {
  /** '' = 예전에 저장한 사본의 줄(이름표가 없어 보정 못 함) */
  id: string;
  kind: OpsLineKind;
  state: OpsLineState;
  /** 보고서에 나가는 값(제외한 줄은 뺄 때의 값) · 지금 자동 취합된 값(손으로 더했거나 원본이 사라졌으면 null) */
  vals: OpsLineVals;
  src: OpsLineVals | null;
  /** 종이의 '처리 결과' 글자(기술지원만) */
  result: string;
  asset: string;
  fix: OpsFix | null;
  issue: OpsLineIssue | null;
  /** 안 고친 칸 중 원본이 바뀌어 따라간 것 */
  followed: OpsLineField[];
  /** 통합 보고서만 — 이 줄이 온 지점(OpsAuto.branches 의 몇째). 손으로 더한 줄·원본이 사라진 줄은 없음(지점 미지정) */
  br?: number;
};
export type OpsFinal = {
  /** 보정을 반영한 숫자(counts·areas·assets·assetMove·byMonth·repeats). 줄은 이 안의 tickets·assetLines 가 아니라 **lines 를 볼 것** */
  auto: OpsAuto;
  lines: OpsLine[];
  /** 담당자가 확인해야 하는 줄 수 */
  issues: number;
};

type Raw = { id: string; kind: OpsLineKind; vals: OpsLineVals; result: string; asset: string; br?: number };

/** 한 건·한 대씩 담은 사본인가(그 전에 저장한 사본은 자동 집계를 다시 해야 보정할 수 있음) */
export function canFix(a: OpsAuto): boolean {
  return a.detail === true;
}

/** 지금 부록 모양으로 담은 사본인가 — 아니면 확정 전 보고서는 열 때 새로 취합하고(query.renewAuto), 확정본은 그때 모양 그대로 둠 */
export function isCurrent(a: OpsAuto): boolean {
  return canFix(a) && a.assetSn === true;
}

/** 보고서에 안 나가는 줄 — 제외했거나 · 예전 묶음 보정이거나 · 지금 원본을 못 읽어 보정만 남은 줄(숫자에도 안 들어감 — 한 대만 있는 목록처럼 보이지 않게) */
export const isOut = (x: OpsLine): boolean => x.state === 'drop' || x.issue?.kind === 'unit' || (x.state === 'edit' && !x.src && x.issue?.kind !== 'gone');

/** 부록 1 에 비어 있는 것 — 자산번호 · 끝났는데 조치 내용 · 지원 방식 · 지원시간(취소·중복은 방식·시간을 안 물음) */
export type OpsGap = 'asset' | 'act' | 'how' | 'time';
export const GAP_LABEL: Record<OpsGap, string> = { asset: '자산번호 없음', act: '조치 내용 없음', how: '지원 방식 미확인', time: '지원시간 미기록' };
export function hasGap(x: OpsLine, g: OpsGap): boolean {
  if (x.kind !== 'ticket' || isOut(x)) return false;
  if (g === 'asset') return !x.vals.code;
  if (g === 'act') return x.vals.outcome === 'done' && !x.vals.act;
  return x.vals.outcome !== 'cancel' && (g === 'how' ? !x.vals.how : supportTime(x.vals).partial);
}

/**
 * 지원 방식·시간 집계 — 부록 1 표와 절감 산정이 같은 값을 씀. remote·visit = 원격·방문 처리 건수(혼합은 양쪽에 — 2026-12-24 전엔 운영 성과에도 나옴) —
 * 방식이 적힌 접수가 하나도 없거나 줄로 다 못 담았으면 null(미집계), notes = 그 아래 글(미확인·미기록 건수를 같이 밝힘).
 */
export function supportOf(a: OpsAuto, lines: readonly OpsLine[]): { sum: SupportSum; remote: number | null; visit: number | null; notes: string[] } {
  const sum = supportSum(lines.filter((x) => x.kind === 'ticket' && !isOut(x)).map((x) => x.vals));
  const whole = canFix(a) && a.ticketsMore === 0;
  const known = whole && sum.total > sum.unknown;
  return { sum, remote: known ? sum.remote + sum.both : null, visit: known ? sum.visit + sum.both : null, notes: whole ? supportNotes(sum) : [] };
}

const ROW_KIND: Record<string, OpsLineKind> = { x: 'now', y: 'new', z: 'out' };
function rawLines(a: OpsAuto): Raw[] {
  const tickets = a.tickets.map(
    (t): Raw => ({
      id: t.id ?? '',
      kind: 'ticket',
      vals: { date: t.date, item: t.item, model: t.model, text: t.summary, qty: 1, outcome: t.outcome, area: t.area, code: t.no ?? '', maker: t.maker ?? '', act: t.act ?? '', how: t.how ?? '', remote: t.remote ?? null, visit: t.visit ?? null, work: t.work ?? null, res: t.result },
      result: t.result,
      asset: t.asset ?? '',
      ...(t.br !== undefined ? { br: t.br } : {}),
    }),
  );
  const assets = a.assetRows
    ? a.assetRows.map(([id, code, item, maker, model, place, state, sn, br]): Raw => ({ id, kind: ROW_KIND[id[0]] ?? 'now', vals: { date: '', item, model, text: '', qty: 1, code, maker, sn: sn ?? '', place, state }, result: '', asset: '', ...(br ? { br: Number(br) } : {}) }))
    : (a.assetLines ?? []).map((x): Raw => ({ id: x.id, kind: x.kind, vals: { date: '', item: x.item, model: x.model, text: '', qty: x.qty }, result: '', asset: '' }));
  return [...tickets, ...assets];
}

// ───────── 칸 다듬기·확인 ─────────

/** 여러 줄로 적은 글 → 한 줄(번호·점으로 시작하는 줄은 그대로, 나머지는 ' / ') */
const flat = (v: unknown): unknown => (typeof v === 'string' ? v.trim().replace(/\s*\n\s*(?=\d+[.)]|[-·•])/g, ' ').replace(/\s*\n\s*/g, ' / ') : v);
function one(v: unknown, max: number): string {
  // eslint-disable-next-line no-control-regex
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim() : '';
  return Array.from(s).slice(0, max).join('').trim();
}
function isDay(s: string): boolean {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
  return !!d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 지원시간(분) — null = 미기록. 0 은 안 받음(모르면 비움) */
const isMin = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= OPS_LINE_MIN_MAX);

/** 준 칸만 다듬어 돌려줌 — 못 쓰는 값(틀린 날짜·정수 아닌 수량)은 그 칸을 뺌. 처리 결과와 outcome 은 늘 짝으로 */
export function cleanVals(v: unknown, kind: OpsLineKind): Partial<OpsLineVals> {
  const x = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const out: Partial<OpsLineVals> = {};
  if (typeof x.date === 'string' && (x.date === '' || isDay(x.date))) out.date = x.date;
  if (typeof x.item === 'string') out.item = one(x.item, OPS_LINE_ITEM_MAX);
  if (typeof x.model === 'string') out.model = one(x.model, OPS_LINE_MODEL_MAX);
  if (typeof x.text === 'string') out.text = one(flat(x.text), OPS_LINE_TEXT_MAX);
  if (typeof x.qty === 'number' && Number.isInteger(x.qty) && x.qty >= 1 && x.qty <= OPS_COUNT_MAX) out.qty = x.qty;
  if (typeof x.code === 'string') out.code = one(x.code, OPS_LINE_CODE_MAX);
  if (typeof x.maker === 'string') out.maker = one(x.maker, OPS_LINE_ITEM_MAX);
  if (kind !== 'ticket') {
    if (typeof x.sn === 'string') out.sn = one(x.sn, OPS_LINE_SN_MAX);
    if (typeof x.place === 'string') out.place = one(x.place, OPS_LINE_PLACE_MAX);
    if (typeof x.state === 'string') out.state = one(x.state, OPS_LINE_ITEM_MAX);
  } else {
    if (typeof x.act === 'string') out.act = one(flat(x.act), OPS_LINE_ACT_MAX);
    // 지점(빈 양식 보고서의 부록 1 — 손으로 적음. 통합 보고서의 지점은 줄의 br)
    if (typeof x.branch === 'string') out.branch = one(x.branch, OPS_LINE_PLACE_MAX);
    if (x.how === '' || OPS_HOWS.includes(x.how as OpsHow)) out.how = x.how as OpsHow | '';
    for (const k of ['remote', 'visit', 'work'] as const) if (isMin(x[k])) out[k] = x[k];
    if (isResult(x.res)) Object.assign(out, { res: x.res, outcome: OPS_RESULTS[x.res] });
    else if (x.outcome === 'open' || x.outcome === 'done' || x.outcome === 'cancel') Object.assign(out, { outcome: x.outcome, res: OUTCOME_LABEL[x.outcome] });
    if (x.area === 'etc' || OPS_AREA_KEYS.includes(x.area as OpsAreaKey)) out.area = x.area as OpsAreaKey | 'etc';
  }
  return out;
}

/** 고른 지원 방식에 안 맞는 시간은 비움 */
const tidy = (v: OpsLineVals): OpsLineVals => (v.how === undefined || v.how === 'both' ? v : { ...v, remote: v.how === 'remote' ? v.remote : null, visit: v.how === 'visit' ? v.visit : null });

/** 줄 이름표 — 접수 = ITAS 접수 번호(32자) · 자산 = x·y·z + works 줄 번호(예전 묶음 = w·n·o) · 손으로 더한 줄 = m 으로 시작 */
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
/** 고치고 견주는 칸(outcome 은 res 와 짝이라 따로 안 봄, work 는 못 고침) */
export const LINE_FIELDS: readonly OpsLineField[] = ['date', 'branch', 'code', 'item', 'maker', 'model', 'how', 'remote', 'visit', 'text', 'act', 'res', 'area', 'sn', 'place', 'state', 'qty'];
/** 이 칸이 달라지면 제외를 다시 확인 — 결과·영역·지원 방식은 처리되면서 바뀌는 것이라 안 봄 */
const DROP_FIELDS: readonly OpsLineField[] = ['date', 'code', 'item', 'model', 'text', 'qty'];
/** 보정에 같이 남기는 원본 칸 — 늘 남기는 것 + 고친 칸(긴 글을 다 남기면 담당자 칸 한도가 금방 참) */
const srcOf = (v: OpsLineVals, mine: readonly OpsLineField[] = []): OpsLineVals => {
  const keep = new Set<OpsLineField>(['date', 'code', 'item', 'model', 'text', 'qty', 'res', 'outcome', 'area', 'how', ...mine]);
  return Object.fromEntries(Object.entries(v).filter(([k]) => keep.has(k as OpsLineField))) as OpsLineVals;
};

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
    if (f === 'text' && kind === 'ticket' && !vals.text) return { field: f, text: '장애 증상을 적어 주세요' };
    if ((f === 'how' || f === 'res') && vals[f] === undefined) return { field: f, text: `${LINE_FIELD_LABEL[f]}을(를) 목록에서 골라 주세요` };
    if ((f === 'remote' || f === 'visit') && !isMin(vals[f])) return { field: f, text: `지원시간은 1~${fmtNum(OPS_LINE_MIN_MAX)} 사이의 분으로 적어 주세요 — 모르면 비워 두세요(0으로 적지 않아요)` };
    if ((f === 'remote' || f === 'visit') && vals[f] && !vals.how) return { field: 'how', text: '지원 방식을 먼저 골라 주세요' };
    if ((f === 'qty' || f === 'code') && kind !== 'ticket' && assetNoKey(vals.code) && (vals.qty ?? 1) > 1) return { field: 'qty', text: '자산번호를 적은 자산은 한 대씩 적어 주세요(수량 1)' };
    if (f === 'qty' && !(Number(vals.qty) >= 1)) return { field: f, text: '수량은 1 이상의 정수로 적어 주세요(빼려면 [제외])' };
  }
  return null;
}

/** 적은 값이 틀릴 수 있는 칸(나머지는 글자라 다듬기만 함) */
const MAY_FAIL = ['date', 'qty', 'how', 'remote', 'visit', 'res'] as const;
/** 새로 더할 때 확인하는 칸 */
export const ADD_FIELDS: readonly OpsLineField[] = ['date', 'item', 'text', 'qty'];

// ───────── 글자 ─────────

export function lineUnit(kind: OpsLineKind): string {
  return kind === 'ticket' ? '건' : '대';
}
export function fieldText(kind: OpsLineKind, f: OpsLineField, v: Partial<OpsLineVals> | null | undefined): string {
  const x = v?.[f];
  if (f === 'qty') return typeof x === 'number' ? `${fmtNum(x)}${lineUnit(kind)}` : '';
  if (f === 'remote' || f === 'visit' || f === 'work') return typeof x === 'number' ? minText(x) : NO_TIME;
  if (f === 'how') return HOW_LABEL[(x as OpsHow) || ''];
  if (f === 'outcome') return x ? OUTCOME_LABEL[x as OpsOutcome] : '';
  if (f === 'area') return x ? areaLabelOf(String(x)) : '';
  return String(x ?? '');
}
const cut = (s: string, max: number): string => (Array.from(s).length > max ? `${Array.from(s).slice(0, max - 1).join('')}…` : s);
/** 한 줄을 가리키는 짧은 이름(이력·안내) — '기술지원 11-05 데스크탑 PC가 느려요' · '현재 등록 자산 A0001 노트북 …' */
export function lineName(kind: OpsLineKind, v: OpsLineVals): string {
  return cut([LINE_KIND_LABEL[kind], v.date.slice(5), kind === 'ticket' ? '' : v.code, v.item, kind === 'ticket' ? v.text || v.model : v.model || v.text].filter(Boolean).join(' '), OPS_PROPOSAL_TITLE_MAX);
}
function lineAll(kind: OpsLineKind, v: OpsLineVals): string {
  return cut([v.date, v.branch, v.code, v.item, v.model, v.sn ? `S/N ${v.sn}` : '', v.text, v.act, v.how ? HOW_LABEL[v.how] : '', v.place, fieldText(kind, 'qty', v), v.res].filter(Boolean).join(' · '), OPS_LOG_TEXT_MAX);
}
/** 이력 한 줄의 앞뒤 값 글자 수 — 증상·조치 글은 통째로 남김 */
export const OPS_LOG_TEXT_MAX = OPS_LINE_ACT_MAX;
const logCut = (f: string, s: string): string => cut(s, ['text', 'act', 'add', 'drop', 'remove', 'restore'].includes(f) ? OPS_LOG_TEXT_MAX : OPS_CHANGE_VALUE_MAX);

// ───────── 최종 값 ─────────

const has = (a: string, b: string): boolean => a === b || (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a)));
/** 같은 일을 두 번 적은 것일 수 있나 — 접수는 같은 날 + (증상이 겹침 · 자산번호가 같음 · 품목·모델이 같음), 자산은 자산번호가 같음(한쪽이라도 번호가 없으면 품목·모델) */
function looksSame(kind: OpsLineKind, a: OpsLineVals, b: OpsLineVals): boolean {
  const same = squash(a.item) === squash(b.item) && squash(a.model) === squash(b.model);
  const [x, y] = [assetNoKey(a.code), assetNoKey(b.code)];
  if (kind !== 'ticket') return x && y ? x === y : same;
  return a.date === b.date && ((!!squash(a.text) && has(squash(a.text), squash(b.text))) || (!!x && x === y) || (same && !!squash(a.model)));
}

/** 지금 보고서에 나가는 줄 중 이 값과 같은 건일 수 있는 것(새로 더할 때 물어봄) */
export function twinOf(a: OpsAuto, fixes: readonly OpsFix[], kind: OpsLineKind, vals: Partial<OpsLineVals>): OpsLine | undefined {
  const v = { ...EMPTY, ...vals };
  return linesOf(a, fixes).find((x) => x.kind === kind && !isOut(x) && (looksSame(kind, v, x.vals) || (!!x.src && looksSame(kind, v, x.src))));
}

const KIND_RANK: Record<OpsLineKind, number> = { ticket: 0, new: 1, out: 2, now: 3 };

function linesOf(a: OpsAuto, fixes: readonly OpsFix[]): OpsLine[] {
  const raws = rawLines(a);
  const fixOf = new Map(fixes.filter((f) => f.act !== 'add').map((f) => [f.id, f]));
  const out: OpsLine[] = [];
  for (const r of raws) {
    const f = r.id ? fixOf.get(r.id) : undefined;
    const base = { id: r.id, kind: r.kind, src: r.vals, asset: r.asset, ...(r.br !== undefined ? { br: r.br } : {}) };
    if (!f) {
      out.push({ ...base, state: 'auto', vals: r.vals, result: r.result, fix: null, issue: null, followed: [] });
      continue;
    }
    // 부록을 나누기 전(2026-12-17) 보정은 품목·모델·내용을 담는 법이 달랐음 — 날짜·수량·결과·영역만 견줌
    const old = f.src!.code === undefined;
    const moved = (k: OpsLineField): boolean => {
      if (old) return k === 'res' ? f.src!.outcome !== r.vals.outcome : (k === 'date' || k === 'qty' || k === 'area') && f.src![k] !== r.vals[k];
      return k in f.src! && f.src![k] !== r.vals[k];
    };
    if (f.act === 'drop') {
      const fields = DROP_FIELDS.filter(moved);
      out.push({ ...base, state: 'drop', vals: r.vals, result: r.result, fix: f, issue: fields.length ? { kind: 'changed', fields } : null, followed: [] });
      continue;
    }
    const mine = LINE_FIELDS.filter((k) => f.vals![k] !== undefined);
    // 원본이 내가 고친 값과 같아졌으면 다툴 것이 없음
    const fields = mine.filter((k) => moved(k) && r.vals[k] !== f.vals![k]);
    const vals = tidy({ ...r.vals, ...f.vals });
    out.push({
      ...base,
      ...(f.vals!.code !== undefined ? { asset: assetNoKey(f.vals!.code) } : {}),
      state: 'edit',
      vals,
      result: canFix(a) ? (vals.res ?? '') : f.vals!.outcome && f.vals!.outcome !== r.vals.outcome ? OUTCOME_LABEL[f.vals!.outcome] : r.result,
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
      out.push({ id: f.id, kind: f.kind, state: 'add', vals, src: null, result: vals.res ?? '', asset: assetNoKey(vals.code), fix: f, issue: twin ? { kind: 'twin', id: twin.id, label: lineName(twin.kind, twin.vals) } : null, followed: [] });
    } else if (!live.has(f.id)) {
      // 원본을 못 읽은 것(임대리스트 오류·앞 달 보고서 없음·줄이 너무 많아 못 담음)과 사라진 것은 다름 — 못 읽었으면 다투지 않고 보정만 남겨 둠
      const read = f.kind === 'ticket' ? a.ticketsMore === 0 : f.kind === 'now' ? a.assets.state !== 'error' && !a.assetsMore && !a.assetsHeld : a.assetMove !== null;
      const vals = { ...f.src!, ...(f.vals ?? {}) };
      const unit = canFix(a) && f.kind !== 'ticket' && /^[wno]/.test(f.id);
      out.push({ id: f.id, kind: f.kind, state: f.act, vals, src: null, result: vals.res ?? '', asset: '', fix: f, issue: unit ? { kind: 'unit' } : read && f.act === 'edit' ? { kind: 'gone' } : null, followed: [] });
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

  const shown = lines.filter((x) => x.kind === 'ticket' && !isOut(x));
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
  const more = kind === 'ticket' ? a.ticketsMore : kind === 'now' ? (a.assetsMore ?? 0) : 0;
  return { auto: pick(a), listed: sum(rawLines(a)), more, final: pick(fin.auto), shown: sum(fin.lines.filter((x) => !isOut(x))) + more };
}

// ───────── 보정 저장 ─────────

const OLD_AUTO = '이 보고서는 부록을 나누기 전 방식으로 취합돼 줄마다 고칠 수 없어요 — [자동 집계 다시 하기]를 먼저 눌러 주세요';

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
    const put = (kind: OpsLineKind, v: OpsLineVals, field: string, from: string, to: string) => log.push({ at, by, part: 'line', on: lineName(kind, v), field, from: logCut(field, from), to: logCut(field, to), ...(why ? { why } : {}) });
    const set = (f: OpsFix): void => {
      const i = fixes.findIndex((x) => x.id === f.id);
      if (i < 0) fixes.push(f);
      else fixes[i] = f;
    };
    const needWhy = Array.from(why).length < 2;

    if (o.op === 'add') {
      if (fixes.some((x) => x.id === o.id)) continue;
      const got = cleanVals(o.vals, o.kind);
      const wrong = MAY_FAIL.filter((k) => k in o.vals && got[k] === undefined);
      const vals: Partial<OpsLineVals> = { date: '', item: '', model: '', text: '', code: '', maker: '', ...got };
      if (o.kind === 'ticket') Object.assign(vals, { how: '', act: '', res: '완료', outcome: 'done' }, got, { area: fillArea(vals) });
      const bad = lineProblem(o.kind, vals, [...ADD_FIELDS, ...wrong, ...(['remote', 'visit'] as const).filter((k) => got[k])], a, true);
      if (bad) return no(`추가할 이력 — ${bad.text}`);
      if (needWhy) return no('추가하는 사유를 2자 이상 적어 주세요(이력에 남아요)');
      const full = tidy(vals as OpsLineVals);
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
      else put(kind, raw.vals, 'restore', fix.act === 'drop' ? '수동 제외' : LINE_FIELDS.filter((k) => fix.vals![k] !== undefined).map((k) => `${fieldLabel(kind, k)} ${fieldText(kind, k, fix.vals)}`).join(', '), `자동 취합 값으로(${lineAll(kind, raw.vals)})`);
      continue;
    }
    if (o.op === 'keep') {
      if (!fix || !line.issue) continue;
      if (line.issue.kind === 'unit') return no(`'${lineName(kind, line.vals)}' — 예전에 품목 묶음으로 보정한 것이라 그대로 둘 수 없어요. [원본 따르기]로 지운 뒤 자산 한 대씩 고쳐 주세요`);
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
        put(kind, line.vals, 'keep', `원본 ${fields.map((k) => `${fieldLabel(kind, k)} ${fieldText(kind, k, fix.src) || '(빈칸)'} → ${fieldText(kind, k, raw!.vals) || '(빈칸)'}`).join(', ')}`, fix.act === 'drop' ? '제외 유지' : '보정 값 유지');
        set({ ...fix, src: srcOf(raw!.vals, fields) });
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
      set({ id: o.id, kind, act: 'drop', src: srcOf(raw.vals), why, by, at });
      continue;
    }
    // edit
    if (fix?.act === 'drop') return no('제외한 이력은 먼저 [복원]한 뒤 고쳐 주세요');
    const patch = cleanVals(o.vals, kind);
    const before = line.vals;
    const wrong = MAY_FAIL.filter((k) => k in o.vals && patch[k] === undefined);
    const merged: OpsLineVals = { ...before, ...patch };
    const after = tidy(merged);
    const touched = LINE_FIELDS.filter((k) => after[k] !== before[k]);
    const asked = (['remote', 'visit'] as const).filter((k) => patch[k]);
    const bad = lineProblem(kind, { ...merged, ...(wrong.length ? { [wrong[0]]: undefined } : {}) }, [...new Set([...wrong, ...touched, ...asked])], a, fix?.act === 'add');
    if (bad) return no(`'${lineName(kind, before)}' — ${bad.text}`);
    if (!touched.length) continue;
    for (const k of touched) put(kind, before, k, fieldText(kind, k, before), fieldText(kind, k, after));
    if (!raw) {
      set({ ...fix!, vals: after, why, by, at });
      continue;
    }
    const mine = LINE_FIELDS.filter((k) => after[k] !== raw.vals[k]);
    if (!mine.length) fixes = fixes.filter((x) => x.id !== o.id); // 원본과 같은 값으로 되돌려 적음
    else set({ id: o.id, kind, act: 'edit', vals: Object.fromEntries((mine.includes('res') ? [...mine, 'outcome' as const] : mine).map((k) => [k, after[k]])) as Partial<OpsLineVals>, src: srcOf(raw.vals, mine), why, by, at });
  }
  if (fixes.length > OPS_FIXES_MAX) return no(`한 보고서에 손으로 보정할 수 있는 이력은 ${OPS_FIXES_MAX}개까지예요`);
  if (!log.length) return { ok: true, manual: m, changed: 0 };
  const next: OpsManual = { ...m, fixes };
  if (!fixes.length) delete next.fixes;
  return { ok: true, manual: withChanges(next, log), changed: log.length };
}
