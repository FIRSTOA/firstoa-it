/**
 * IT 운영 보고서 — 업무시간·비용 절감 추정 산정(순수 — 화면·편집 창·PDF·서버 저장이 같은 함수를 씀).
 * 사용자 2026-12-22 "월간 IT 운영 보고서 절감 효과 산정 기능 수정":
 * - 입력 ① 원격지원 건수 ② 방문지원 횟수 ③ 현장 작업시간(시간). 기본값은 처리 기록(기술지원 부록 줄 — 상세 이력 보정 반영)에서 세고 담당자가 고침.
 *   방식이 안 적힌 접수는 어느 쪽으로도 안 셈(lines.supportOf 와 같은 수 — 운영 성과의 원격처리·방문처리와 같은 칸).
 *   현장 작업시간 = 방문(혼합 포함) 접수에 적힌 방문 작업시간 합계. 방문이 없으면 0, 방문은 있는데 시간이 하나도 안 적혔으면 null(미기록 — 0 과 다름).
 * - 예상 비용 절감 = 원격 × 30,000 + 방문 × 50,000 + 현장 시간 × 30,000(단가는 types.OPS_SAVING_RATE 한 곳). 셋 중 하나라도 비면 null(산정 전).
 * - 업무시간 절감 = (원격 + 방문) × 건당 절감시간 기준(분, 담당자) ÷ 60 — 예전 산식(확인된 건수 × 건당 분 ÷ 60)의 건수 자리에 원격·방문을 넣은 것.
 *   현장 작업시간은 안 넣음(실제 일한 시간이지 고객이 아낀 시간이 아님). 기준이 없으면 산정 전(계수를 지어내지 않음).
 *   담당자가 확정한 값(saveHours)이 있으면 그 값 — 자동 산정이 바뀌어도 덮어쓰지 않음.
 * - 손으로 고치면 사유 필수 · 사람·때·그때 자동값(savingMeta) · 앞뒤 값 이력(changes, part 'saving'). 이력은 서버가 저장된 값과 견줘 만듦.
 * - 예전 산정(근거 건수 × 건당 분 × 인건비)으로 확정한 보고서는 그 모양 그대로(legacy) — savingV 가 없는 확정본.
 */
import { supportOf, type OpsLine } from './lines';
import { fmtNum, savingsOf } from './paperText';
import { withChanges, type SectionResult } from './sections';
import {
  OPS_COUNT_MAX,
  OPS_HOURS_MAX,
  OPS_MINUTES_MAX,
  OPS_REASON_MAX,
  OPS_SAVING_KEYS,
  OPS_SAVING_RATE,
  type OpsAuto,
  type OpsChange,
  type OpsManual,
  type OpsSavingEdits,
  type OpsSavingKey,
  type OpsSavingMeta,
} from './types';

export const SAVING_LABEL: Record<OpsSavingKey, string> = {
  remoteCount: '원격지원 건수',
  visitCount: '방문지원 횟수',
  siteHours: '현장 작업시간',
  saveMinutes: '건당 절감시간 기준',
  saveHours: '업무시간 절감',
};
const OBJ: Record<OpsSavingKey, string> = {
  remoteCount: '원격지원 건수를',
  visitCount: '방문지원 횟수를',
  siteHours: '현장 작업시간을',
  saveMinutes: '건당 절감시간 기준을',
  saveHours: '업무시간 절감을',
};
const UNIT: Record<OpsSavingKey, string> = { remoteCount: '건', visitCount: '회', siteHours: '시간', saveMinutes: '분', saveHours: '시간' };
const NONE: Record<OpsSavingKey, string> = { remoteCount: '미집계', visitCount: '미집계', siteHours: '미기록', saveMinutes: '미설정', saveHours: '산정 전' };
/** 고객에게 보이는 안내(사용자 작업서 문구 그대로) */
export const SAVING_NOTICE = '예상 비용 절감은 원격지원·방문지원·현장 작업시간을 기준 단가로 환산한 추정 금액이며, 실제 지출 절감액과 다를 수 있습니다.';

export const isHourKey = (k: OpsSavingKey): boolean => k === 'siteHours' || k === 'saveHours';
/** 0.01 시간 단위로 */
export const hours2 = (h: number): number => Math.round(h * 100) / 100;
/** 1.5 → '1.5' · 4 → '4' · 0.83 → '0.83' */
export const hoursNum = (h: number): string => hours2(h).toLocaleString('ko-KR', { maximumFractionDigits: 2 });
export const wonOf = (n: number): string => `${fmtNum(n)}원`;
export const unitOf = (k: OpsSavingKey): string => UNIT[k];

/** 칸 값 글자 — 없으면 '미집계'·'미기록'·'미설정'·'산정 전' */
export function savingText(k: OpsSavingKey, v: number | null | undefined): string {
  if (typeof v !== 'number') return NONE[k];
  return `${isHourKey(k) ? hoursNum(v) : fmtNum(v)}${UNIT[k]}`;
}

/** 단가 글 — '원격지원 1건 30,000원 · 방문지원 1회 50,000원 · 현장 작업 1시간 30,000원' */
export const RATE_TEXT = `원격지원 1건 ${wonOf(OPS_SAVING_RATE.remote)} · 방문지원 1회 ${wonOf(OPS_SAVING_RATE.visit)} · 현장 작업 1시간 ${wonOf(OPS_SAVING_RATE.siteHour)}`;

/** 칸 값이 맞나 — 건수·분은 0 이상 정수, 시간은 0 이상 소수 둘째 자리까지 */
export function savingValueOk(k: OpsSavingKey, v: unknown): v is number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return false;
  if (isHourKey(k)) return v <= OPS_HOURS_MAX && Math.abs(Math.round(v * 100) - v * 100) < 1e-6;
  return Number.isInteger(v) && v <= (k === 'saveMinutes' ? OPS_MINUTES_MAX : OPS_COUNT_MAX);
}
export function savingValueError(k: OpsSavingKey): string {
  if (isHourKey(k)) return `${SAVING_LABEL[k]} — 0 이상, 소수 둘째 자리까지 적어 주세요(예: 1.5 · 음수는 안 돼요)`;
  return `${SAVING_LABEL[k]} — 0 이상의 정수로 적어 주세요(음수는 안 돼요)`;
}

// ───────── 자동값 ─────────

export type SavingAuto = {
  remoteCount: number | null;
  visitCount: number | null;
  siteHours: number | null;
  /** 방문(혼합 포함) 접수 수 · 그중 방문 작업시간이 안 적힌 수 · 방식이 안 적힌 접수 수 · 처리 기록으로 셀 수 있었나 */
  visits: number;
  siteMiss: number;
  unknown: number;
  both: number;
  counted: boolean;
};

export function savingAutoOf(a: OpsAuto, lines: readonly OpsLine[]): SavingAuto {
  const sup = supportOf(a, lines);
  const s = sup.sum;
  const visits = s.visit + s.both;
  const counted = sup.visit !== null;
  const site = !counted ? null : !visits ? 0 : s.visitMin > 0 ? hours2(s.visitMin / 60) : null;
  return { remoteCount: sup.remote, visitCount: sup.visit, siteHours: site, visits, siteMiss: counted ? s.visitMiss : 0, unknown: s.unknown, both: s.both, counted };
}

/** 업무시간 절감 자동 산정 — (원격 + 방문) × 기준 분 ÷ 60, 0.1 시간 단위(예전 산식과 같은 반올림) */
export function hoursAutoOf(remote: number | null, visit: number | null, minutes: number | null): number | null {
  if (remote === null || visit === null || minutes === null) return null;
  return Math.round(((remote + visit) * minutes) / 6) / 10;
}

export type CostParts = { remote: number; visit: number; site: number };

/** 예상 비용 절감 — 현장 시간은 0.01 시간 단위 정수로 곱함(소수 오차 없게) */
export function costOf(remote: number | null, visit: number | null, site: number | null): { total: number; parts: CostParts } | null {
  if (remote === null || visit === null || site === null) return null;
  const parts = { remote: remote * OPS_SAVING_RATE.remote, visit: visit * OPS_SAVING_RATE.visit, site: Math.round((Math.round(site * 100) * OPS_SAVING_RATE.siteHour) / 100) };
  return { total: parts.remote + parts.visit + parts.site, parts };
}

// ───────── 보고서에 나가는 값 ─────────

export type SavingRow = { key: OpsSavingKey; auto: number | null; own: number | null; shown: number | null; meta: OpsSavingMeta | null };
export type Saving = {
  /** 예전 산정으로 확정한 보고서(그때 모양 그대로) */
  legacy: boolean;
  rows: Record<OpsSavingKey, SavingRow>;
  base: SavingAuto;
  /** 예상 비용 절감(원)과 그 셋 — null = 산정 전 */
  cost: number | null;
  parts: CostParts | null;
  /** 보고서에 나가는 업무시간 절감(시간) · 자동 산정값 */
  hours: number | null;
  hoursAuto: number | null;
  /** 비용 산정에 빈 칸 */
  missing: OpsSavingKey[];
};

const ownOf = (m: OpsManual, k: OpsSavingKey): number | null => {
  const v = m[k];
  return typeof v === 'number' ? v : null;
};

export const isLegacySaving = (m: OpsManual, final: boolean): boolean => final && m.savingV !== 2;

/** final = 확정한 보고서인가(예전 산정 확정본을 가려냄) */
export function savingOf(a: OpsAuto, lines: readonly OpsLine[], m: OpsManual, final: boolean): Saving {
  const base = savingAutoOf(a, lines);
  const row = (key: OpsSavingKey, auto: number | null): SavingRow => {
    const own = ownOf(m, key);
    return { key, auto, own, shown: own ?? auto, meta: own !== null ? (m.savingMeta?.[key] ?? null) : null };
  };
  const remoteCount = row('remoteCount', base.remoteCount);
  const visitCount = row('visitCount', base.visitCount);
  const siteHours = row('siteHours', base.siteHours);
  const saveMinutes = row('saveMinutes', null);
  const hoursAuto = hoursAutoOf(remoteCount.shown, visitCount.shown, saveMinutes.shown);
  const rows = { remoteCount, visitCount, siteHours, saveMinutes, saveHours: row('saveHours', hoursAuto) };
  if (isLegacySaving(m, final)) {
    const old = savingsOf(m);
    return { legacy: true, rows, base, cost: old.cost, parts: null, hours: old.hours, hoursAuto: null, missing: [] };
  }
  const c = costOf(remoteCount.shown, visitCount.shown, siteHours.shown);
  const missing = (['remoteCount', 'visitCount', 'siteHours'] as const).filter((k) => rows[k].shown === null);
  return { legacy: false, rows, base, cost: c?.total ?? null, parts: c?.parts ?? null, hours: rows.saveHours.shown, hoursAuto, missing };
}

/** 비용 산식 글 — '원격지원 3건 × 30,000원 + 방문지원 2회 × 50,000원 + 현장 작업시간 4시간 × 30,000원 = 310,000원' */
export function costFormula(sv: Saving): string {
  const r = sv.rows;
  const head = [
    `원격지원 ${savingText('remoteCount', r.remoteCount.shown)} × ${wonOf(OPS_SAVING_RATE.remote)}`,
    `방문지원 ${savingText('visitCount', r.visitCount.shown)} × ${wonOf(OPS_SAVING_RATE.visit)}`,
    `현장 작업시간 ${savingText('siteHours', r.siteHours.shown)} × ${wonOf(OPS_SAVING_RATE.siteHour)}`,
  ].join(' + ');
  return sv.cost === null ? head : `${head} = ${wonOf(sv.cost)}`;
}

/** 업무시간 절감 산식 글 — '(원격 3건 + 방문 2회) × 건당 20분 ÷ 60 = 1.7시간' */
export function hoursFormula(sv: Saving): string {
  const r = sv.rows;
  const head = `(원격 ${savingText('remoteCount', r.remoteCount.shown)} + 방문 ${savingText('visitCount', r.visitCount.shown)}) × 건당 ${savingText('saveMinutes', r.saveMinutes.shown)} ÷ 60`;
  return sv.hoursAuto === null ? head : `${head} = ${savingText('saveHours', sv.hoursAuto)}`;
}

/** 자동값의 근거 한 줄(편집 창) */
export function savingAutoWhy(k: OpsSavingKey, sv: Saving): string {
  const b = sv.base;
  const unk = b.unknown ? ` · 방식이 안 적힌 ${fmtNum(b.unknown)}건은 안 셈` : '';
  if (k === 'remoteCount' || k === 'visitCount') {
    if (!b.counted) return '처리 기록에 원격·방문이 적힌 접수가 없어 셀 수 없어요';
    return `처리 기록에 방식이 적힌 접수로 셈${b.both ? `(원격·방문 혼합 ${fmtNum(b.both)}건은 양쪽에)` : ''}${unk}`;
  }
  if (k === 'siteHours') {
    if (!b.counted) return '처리 기록에 원격·방문이 적힌 접수가 없어 셀 수 없어요';
    if (!b.visits) return '방문 접수가 없어 0시간';
    if (b.siteHours === null) return `방문 ${fmtNum(b.visits)}건 모두 방문 작업시간이 안 적혀 있어요(미기록 — 0시간과 달라요)`;
    return `방문 ${fmtNum(b.visits)}건에 적힌 방문 작업시간 합계${b.siteMiss ? ` · 시간 미기록 ${fmtNum(b.siteMiss)}건은 빠짐` : ''}`;
  }
  if (k === 'saveMinutes') return '자동값 없음 — 담당자가 정하는 기준이에요';
  if (sv.rows.saveMinutes.shown === null) return '건당 절감시간 기준을 먼저 적어 주세요';
  if (sv.hoursAuto === null) return '원격·방문 건수가 비어 있어 산정 전';
  return hoursFormula(sv);
}

// ───────── 고치기(편집 창 → 서버) ─────────

const oneLine = (v: unknown, max: number): string => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  return Array.from(s).length > max
    ? `${Array.from(s)
        .slice(0, max - 1)
        .join('')}…`
    : s;
};

/** 절감 칸 고치기 — 손으로 적으면 사유 필수, 자동값으로 되돌리기(value null)는 사유 없어도 됨. 바뀐 칸마다 이력 한 줄. 하나라도 바뀌면 savingV 2 */
export function applySaving(a: OpsAuto, lines: readonly OpsLine[], m: OpsManual, edits: OpsSavingEdits, by: string, at: string): SectionResult {
  const base = savingAutoOf(a, lines);
  const next: OpsManual = { ...m, savingMeta: { ...(m.savingMeta ?? {}) } };
  const meta = next.savingMeta!;
  const log: OpsChange[] = [];
  const shown = (k: 'remoteCount' | 'visitCount'): number | null => ownOf(next, k) ?? base[k];
  const autoOf = (k: OpsSavingKey): number | null => (k === 'saveHours' ? hoursAutoOf(shown('remoteCount'), shown('visitCount'), ownOf(next, 'saveMinutes')) : k === 'saveMinutes' ? null : base[k]);
  // 업무시간 절감은 맨 뒤 — 같이 고친 원격·방문·기준으로 자동값을 셈
  for (const key of OPS_SAVING_KEYS) {
    const e = edits[key];
    if (!e) continue;
    const before = ownOf(next, key);
    const had = before !== null;
    const reason = oneLine(e.reason, OPS_REASON_MAX);
    const autoNow = autoOf(key);
    const from = had ? `${savingText(key, before)}(수동)` : key === 'saveMinutes' ? '기준 없음' : `${savingText(key, autoNow)}(자동)`;
    if (e.value === null) {
      if (!had) continue;
      delete next[key];
      delete meta[key];
      log.push({ at, by, part: 'saving', on: key, field: 'value', from, to: key === 'saveMinutes' ? '기준 지움' : `자동으로(${savingText(key, autoOf(key))})`, ...(reason ? { why: reason } : {}) });
      continue;
    }
    if (!savingValueOk(key, e.value)) return { ok: false, error: savingValueError(key) };
    if (Array.from(reason).length < 2) return { ok: false, error: `${OBJ[key]} 고칠 때는 사유를 적어 주세요(이력에 남아요)` };
    const v = isHourKey(key) ? hours2(e.value) : e.value;
    if (had && before === v && meta[key]?.reason === reason) continue;
    next[key] = v;
    meta[key] = { by, at, reason, auto: autoNow };
    log.push({ at, by, part: 'saving', on: key, field: 'value', from, to: `${savingText(key, v)}(수동)`, why: reason });
  }
  if (!log.length) return { ok: true, manual: m, changed: 0 };
  if (!Object.keys(meta).length) delete next.savingMeta;
  next.savingV = 2;
  return { ok: true, manual: withChanges(next, log), changed: log.length };
}
