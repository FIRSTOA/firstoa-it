/**
 * IT 운영 보고서 — 빈 양식 보고서 규칙(순수 — 서버 저장·화면·PDF·목록이 같이 씀). 사용자 2026-12-24 "신규 업체 수동 등록 및 빈 월간 보고서 생성".
 * - 빈 양식 = ITAS·임대리스트·고객 환경 파악을 **읽지 않고** 만든 사본(auto.blank — 숫자 0 · 줄 없음). 디자인은 보통 보고서와 같은 종이.
 * - 종이에는 담당자가 적은 것만 나감. 안 적은 칸은 '미입력'(BLANK_NONE) — **0 을 적어야 0건**(미확인과 실제 0 을 가름).
 * - 부록 1·2 에 적은 줄은 상세 이력 보정(manual.fixes — lines.ts)과 같은 길로 들어가 건수·자산 대수에도 들어감.
 *   기술지원 건수는 본문 [수정]에서 숫자로도 적을 수 있고(manual.ticketTotal), 적은 숫자가 줄로 센 수보다 앞. 완료·진행 칸은 2026-12-24 본문에서 뺌 — 예전에 적은 ticketDone·ticketOpen 은 그대로 계속 씀.
 * - 자동 취합(초안 만들기·[자동 집계 다시 하기]·예전 부록 새로 취합·통합 지점 다시 취합)이 이 사본을 **절대 덮지 않음** —
 *   store.updateReportAuto 의 DB 조건(auto->>blank is null) + 부르는 곳마다 한 번 더. 나중에 ITAS 접수가 생겨도 손으로 적은 값은 그대로.
 * - 손으로 적는 칸의 사유는 비워도 됨(견줄 자동값이 없음) → 이력에는 OPS_BLANK_WHY.
 */
import { periodRange } from './period';
import { OPS_AREAS, type OpsAuto, type OpsFixOp, type OpsManual } from './types';

/** 빈 양식에서 사유를 비운 칸의 이력 글(견줄 자동값이 없어 사유를 안 받음) */
export const OPS_BLANK_WHY = '빈 양식 직접 입력';

/** 빈 양식에서 안 적은 칸 글자 */
export const BLANK_NONE = '미입력';

export const isBlank = (a: { blank?: true } | null | undefined): boolean => a?.blank === true;

/** 빈 양식 사본 — 기간·업체만 정하고 숫자는 0, 줄은 없음(부록은 지금 모양 — 줄별로 적을 수 있게 detail·assetSn) */
export function blankAuto(period: string, company: { key: string; name: string }, nowIso: string): OpsAuto {
  const { from, to } = periodRange(period);
  return {
    v: 2,
    computedAt: nowIso,
    period,
    from,
    to,
    company: { key: company.key, name: company.name, names: [], flag: '' },
    counts: { received: 0, done: 0, open: 0, cancel: 0, transfer: 0, swap: 0 },
    areas: OPS_AREAS.map((a) => ({ key: a.key, received: 0, done: 0, open: 0 })),
    unclassified: 0,
    assets: { state: 'unlinked', readAt: null, code: 'blank' },
    assetsPrev: null,
    assetMove: null,
    detail: true,
    assetRows: [],
    assetSn: true,
    env: { state: 'none' },
    tickets: [],
    ticketsMore: 0,
    repeats: [],
    devices: 0,
    byMonth: null,
    blank: true,
  };
}

export type BlankTickets = { received: number | null; done: number | null; open: number | null };

/**
 * 빈 양식의 기술지원 건수 — 담당자가 적은 수 → 부록 1 에 적은 줄로 센 수(줄이 하나라도 있을 때) → null('미입력').
 * a = 상세 이력 보정까지 반영한 최종 사본(lines.finalOf().auto) — 빈 사본은 0 에서 시작하므로 접수 수 = 부록 1 에 적은(빼지 않은) 줄의 건수.
 */
export function blankTickets(a: OpsAuto, m: OpsManual): BlankTickets {
  const rows = a.counts.received > 0;
  const pick = (own: number | null | undefined, counted: number): number | null => (typeof own === 'number' ? own : rows ? counted : null);
  return { received: pick(m.ticketTotal, a.counts.received), done: pick(m.ticketDone, a.counts.done), open: pick(m.ticketOpen, a.counts.open) };
}

/** 빈 양식 보고서가 아니면 기술지원 숫자 칸을 버림(ITAS 로 만든 보고서의 건수는 ITAS·상세 이력 보정으로만) */
export function dropTicketNums(m: OpsManual): OpsManual {
  if (m.ticketTotal === undefined && m.ticketDone === undefined && m.ticketOpen === undefined) return m;
  const { ticketTotal: _t, ticketDone: _d, ticketOpen: _o, ...rest } = m;
  return rest;
}

/** 빈 양식 — 사유를 2자 미만으로 비운 칸은 OPS_BLANK_WHY 로(이력에는 남음) */
export function blankWhy(why: unknown): string {
  const s = typeof why === 'string' ? why.replace(/\s+/g, ' ').trim() : '';
  return Array.from(s).length >= 2 ? s : OPS_BLANK_WHY;
}

/** 빈 양식 — 숫자 칸 편집(관리 자산·절감 산정)의 사유 채우기 */
export function blankReasons<E extends Partial<Record<string, { value: number | null; reason: string }>>>(edits: E): E {
  const out: Record<string, { value: number | null; reason: string }> = {};
  for (const [k, e] of Object.entries(edits)) if (e) out[k] = { value: e.value, reason: blankWhy(e.reason) };
  return out as E;
}

/** 빈 양식 — 부록 줄 추가·수정·삭제의 사유 채우기 */
export const blankFixOps = (ops: readonly OpsFixOp[]): OpsFixOp[] => ops.map((o) => ({ ...o, why: blankWhy(o.why) }));
