/**
 * IT 운영 보고서 — 집계(순수). ITAS 접수 줄(source.ts 가 읽어 다듬은 OpsTicket) → 업체별 숫자 · 한 업체의 자동 집계 사본(OpsAuto).
 * 지어내는 숫자 없음: 접수·완료·진행·취소 건수, 영역별 건수, 같은 기기 반복 접수만 셈. 처리 시간·절감 시간·절감 금액은 계산하지 않음
 * (완료 시각이 따로 저장돼 있지 않고, 금액 근거가 없음 — 사용자 요청 "임의로 계산하지 마세요").
 */
import { areaOf } from './areas';
import {
  companyFlagOf,
  distinctNames,
  NO_NAME_KEY,
  pickDisplayName,
  resolveCompanies,
  similarKeys,
  textDisplayName,
  type CompanyLink,
  type CompanyPick,
  type KnownCompany,
} from './company';
import { isMonthPeriod, periodRange } from './period';
import {
  OPS_AREA_KEYS,
  OPS_AREAS,
  type OpsAssets,
  type OpsAuto,
  type OpsCompanyFlag,
  type OpsEnv,
  type OpsOutcome,
  type OpsTicketLine,
} from './types';

/** source.ts 가 만든 접수 한 줄(목록 칸만 — 연락처·주소·증상 원문 없음) */
export type OpsTicket = {
  id: string;
  receiptDate: string;
  vendor: string;
  leaseNo: string;
  assetNo: string;
  model: string;
  item: string;
  title: string;
  /** 가져올 때 전화 꼴을 가린 요약 */
  summary: string;
  outcome: OpsOutcome;
  /** 끝난 접수의 처리여부 글자(우리 처리 기록 → CS → 시트 순), 진행 중이면 '' */
  result: string;
  /** 처리여부 꼴 — rules.sheetStatusKind 결과(끝난 접수만 뜻 있음) */
  resultKind: 'none' | 'open' | 'done' | 'transfer' | 'swap' | 'cancel';
};

export type OpsCompanyGroup = {
  key: string;
  name: string;
  names: string[];
  flag: OpsCompanyFlag;
  /** 어떻게 묶었나(company.ts resolveCompanies) */
  link: CompanyLink;
  similar: string[];
  tickets: OpsTicket[];
  received: number;
  done: number;
  open: number;
  cancel: number;
};

/**
 * 접수 → 업체 묶음(접수 많은 순, 같으면 이름 순). known = 이 기간 저장된 보고서·works 거래처(company.ts resolveCompanies ①②).
 * similar 는 다른 업체 이름.
 */
export function groupByCompany(tickets: readonly OpsTicket[], known: { saved?: readonly KnownCompany[]; works?: readonly KnownCompany[] } = {}): OpsCompanyGroup[] {
  const picks = resolveCompanies(
    tickets.map((t) => t.vendor),
    known,
  );
  const byKey = new Map<string, { pick: CompanyPick; list: OpsTicket[] }>();
  for (const t of tickets) {
    const p = picks.get(String(t.vendor ?? '')) ?? { key: NO_NAME_KEY, link: 'text' as const, name: '' };
    const cur = byKey.get(p.key);
    if (cur) {
      cur.list.push(t);
      if (cur.pick.link === 'text' && p.link !== 'text') cur.pick = p;
    } else byKey.set(p.key, { pick: p, list: [t] });
  }
  const groups: OpsCompanyGroup[] = [];
  for (const [key, { pick, list }] of byKey) {
    const rawNames = list.map((t) => t.vendor);
    let done = 0;
    let open = 0;
    let cancel = 0;
    for (const t of list) {
      if (t.outcome === 'open') open += 1;
      else if (t.outcome === 'cancel') cancel += 1;
      else done += 1;
    }
    const flag = companyFlagOf(key);
    groups.push({
      key,
      name: flag === 'no_name' ? '(업체명 없음)' : pick.name || textDisplayName(key, rawNames) || pickDisplayName(rawNames) || key,
      names: distinctNames(rawNames),
      flag,
      link: pick.link,
      similar: [],
      tickets: list,
      received: list.length,
      done,
      open,
      cancel,
    });
  }
  const sim = similarKeys(groups.map((g) => g.key));
  const nameOf = new Map(groups.map((g) => [g.key, g.name]));
  for (const g of groups) g.similar = (sim.get(g.key) ?? []).map((k) => nameOf.get(k) ?? k).slice(0, 5);
  groups.sort((a, b) => b.received - a.received || a.name.localeCompare(b.name, 'ko'));
  return groups;
}

/** 이 기간 접수가 없는 업체의 빈 묶음(등록 업체·점검만 있는 업체 — 접수 0건) */
export function emptyGroup(key: string, name: string): OpsCompanyGroup {
  return { key, name, names: [], flag: companyFlagOf(key), link: 'saved', similar: [], tickets: [], received: 0, done: 0, open: 0, cancel: 0 };
}

/** 자산번호 정리(비교용) — 대문자·글자·숫자만, 3자 미만은 '' */
export function assetKey(s: string | null | undefined): string {
  const k = String(s ?? '').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
  return Array.from(k).length >= 3 ? k : '';
}

const TICKET_LINES_MAX = 80;

function line(s: string, max: number): string {
  return Array.from(String(s ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('');
}

/** 처리여부 글자(종이에 보일 것) — 끝났는데 글자가 없으면 '완료', 취소면 원문 */
function resultText(t: OpsTicket): string {
  if (t.outcome === 'open') return '진행 중';
  const r = line(t.result, 20);
  if (r) return r;
  return t.outcome === 'cancel' ? '취소' : '완료';
}

/**
 * 앞 기간과 지금의 자산번호 목록(겹친 번호도 개수대로)을 견줘 늘어난·줄어든 대수 — 늘어난 수 − 줄어든 수 = 대수 변동.
 */
export function assetMoveOf(prev: readonly string[], now: readonly string[]): { added: number; removed: number } {
  const left = new Map<string, number>();
  for (const c of prev) left.set(c, (left.get(c) ?? 0) + 1);
  let added = 0;
  for (const c of now) {
    const n = left.get(c) ?? 0;
    if (n > 0) left.set(c, n - 1);
    else added += 1;
  }
  let removed = 0;
  for (const n of left.values()) removed += n;
  return { added, removed };
}

/**
 * 한 업체의 자동 집계 사본. assets = works 로 찾은 관리 자산 수(assets.ts), assetsPrev·prevCodes = 앞 기간 보고서에 저장된 값,
 * env = 고객 환경 파악 점검 사본(env.ts).
 * tickets 는 접수일 순(같으면 들어온 순) 앞 80줄 + 나머지 수.
 */
export function buildAuto(input: {
  period: string;
  group: Pick<OpsCompanyGroup, 'key' | 'name' | 'names' | 'flag' | 'tickets'>;
  assets: OpsAssets;
  assetsPrev: OpsAuto['assetsPrev'];
  assetCodes?: readonly string[] | null;
  prevCodes?: readonly string[] | null;
  env: OpsEnv;
  nowIso: string;
}): OpsAuto {
  const { period, group, assets, assetsPrev, assetCodes, prevCodes, env, nowIso } = input;
  const { from, to } = periodRange(period);
  const list = [...group.tickets].sort((a, b) => a.receiptDate.localeCompare(b.receiptDate) || a.id.localeCompare(b.id));

  const counts = { received: list.length, done: 0, open: 0, cancel: 0, transfer: 0, swap: 0 };
  const areaAcc = new Map(OPS_AREA_KEYS.map((k) => [k, { received: 0, done: 0, open: 0 }]));
  let unclassified = 0;
  const lines: OpsTicketLine[] = [];
  const perAsset = new Map<string, { label: string; count: number }>();
  const months = new Map<string, { received: number; done: number; open: number }>();

  for (const t of list) {
    if (t.outcome === 'open') counts.open += 1;
    else if (t.outcome === 'cancel') counts.cancel += 1;
    else {
      counts.done += 1;
      if (t.resultKind === 'transfer') counts.transfer += 1;
      if (t.resultKind === 'swap') counts.swap += 1;
    }
    const area = areaOf(t);
    if (area === 'etc') unclassified += 1;
    else {
      const a = areaAcc.get(area)!;
      a.received += 1;
      if (t.outcome === 'open') a.open += 1;
      else if (t.outcome === 'done') a.done += 1;
    }
    if (lines.length < TICKET_LINES_MAX) {
      lines.push({
        date: t.receiptDate,
        item: line(t.item, 20),
        model: line(t.model, 40),
        summary: line(t.summary || t.title, 120),
        outcome: t.outcome,
        result: resultText(t),
        area,
      });
    }
    const ak = assetKey(t.assetNo);
    if (ak) {
      const cur = perAsset.get(ak);
      if (cur) cur.count += 1;
      else perAsset.set(ak, { label: line(t.model || t.item, 40), count: 1 });
    }
    const m = t.receiptDate.slice(0, 7);
    const mc = months.get(m) ?? { received: 0, done: 0, open: 0 };
    mc.received += 1;
    if (t.outcome === 'open') mc.open += 1;
    else if (t.outcome === 'done') mc.done += 1;
    months.set(m, mc);
  }

  const repeats = [...perAsset.entries()]
    .filter(([, v]) => v.count >= 2)
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([asset, v]) => ({ asset, label: v.label, count: v.count }));

  let byMonth: OpsAuto['byMonth'] = null;
  if (!isMonthPeriod(period)) {
    byMonth = [];
    for (let i = 1; i <= 12; i += 1) {
      const m = `${period}-${String(i).padStart(2, '0')}`;
      const c = months.get(m) ?? { received: 0, done: 0, open: 0 };
      byMonth.push({ month: m, ...c });
    }
  }

  return {
    v: 2,
    computedAt: nowIso,
    period,
    from,
    to,
    company: { key: group.key, name: line(group.name, 120), names: group.names.map((n) => line(n, 120)).slice(0, 5), flag: group.flag },
    counts,
    areas: OPS_AREA_KEYS.map((k) => ({ key: k, ...areaAcc.get(k)! })),
    unclassified,
    assets,
    assetsPrev,
    assetMove: assetCodes && prevCodes ? assetMoveOf(prevCodes, assetCodes) : null,
    ...(assetCodes ? { assetCodes: [...assetCodes] } : {}),
    env,
    tickets: lines,
    ticketsMore: Math.max(0, list.length - lines.length),
    repeats,
    devices: perAsset.size,
    byMonth,
  };
}

/**
 * 아래 auto* 는 ITAS 숫자로 만든 문장 — **수정 화면의 `접수 문장 넣기` 단추용**(사실만). 종이에는 저절로 안 나옴
 * (종이에 저절로 나오는 글은 고객 환경 파악 점검에서 온 것뿐 — env.ts).
 */
export function autoConclusion(a: OpsAuto): string {
  const c = a.counts;
  if (c.received === 0) return '이 기간에 접수된 IT 기술지원 요청이 없습니다.';
  const parts: string[] = [];
  parts.push(`이 기간 IT 기술지원 요청 ${c.received}건 중 ${c.done}건을 처리 완료했습니다.`);
  if (c.open > 0) parts.push(`${c.open}건은 현재 진행 중이며 이어서 조치합니다.`);
  else parts.push('진행 중인 요청은 없습니다.');
  if (c.cancel > 0) parts.push(`(접수 취소·중복 ${c.cancel}건 별도)`);
  return parts.join(' ');
}

/** 관리 필요 사항 후보(사실만 — 고객에게 나가는 글이라 내부 안내 문구는 안 넣음) */
export function autoIssues(a: OpsAuto): string[] {
  const out: string[] = [];
  if (a.counts.open > 0) out.push(`진행 중인 요청 ${a.counts.open}건 — 마무리 필요`);
  for (const r of a.repeats.slice(0, 5)) out.push(`같은 기기 반복 접수 ${r.count}회 — ${r.label || '기기'} (${r.asset})`);
  return out;
}

/** 자동 다음 달 계획 줄(사실만 — 진행 중 건 마무리) */
export function autoPlan(a: OpsAuto): string[] {
  const out: string[] = [];
  if (a.counts.open > 0) out.push(`진행 중인 요청 ${a.counts.open}건 처리 완료`);
  if (a.repeats.length > 0) out.push(`반복 접수 기기 ${a.repeats.length}대 원인 점검`);
  return out;
}

export function areaLabelOf(k: string): string {
  if (k === 'etc') return '영역 못 정함';
  return OPS_AREAS.find((a) => a.key === k)?.label ?? k;
}
