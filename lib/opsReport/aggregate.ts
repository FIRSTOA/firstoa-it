/**
 * IT 운영 보고서 — 집계(순수). ITAS 접수 줄(source.ts 가 읽어 다듬은 OpsTicket) → 업체별 숫자 · 한 업체의 자동 집계 사본(OpsAuto).
 * 지어내는 숫자 없음: 접수·완료·진행·취소 건수, 영역별 건수, 같은 기기 반복 접수만 셈. 절감 시간·절감 금액은 계산하지 않음(근거가 없음 — 사용자 요청
 * "임의로 계산하지 마세요"). 지원 방식·지원시간은 ITAS 에 적힌 것만(detail.ts — 접수~완료 차이로 안 셈).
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
import type { BranchPart } from './branches';
import { assetNoKey, resultOf, serialOut, type LinkAsset, type LinkBy, type OpsHow } from './detail';
import { isMonthPeriod, periodRange } from './period';
import {
  OPS_AREA_KEYS,
  OPS_AREAS,
  OPS_LINE_CODE_MAX,
  OPS_LINE_ITEM_MAX,
  OPS_LINE_MODEL_MAX,
  OPS_LINE_PLACE_MAX,
  OPS_LINE_TEXT_MAX,
  type OpsAssetRow,
  type OpsAssets,
  type OpsAuto,
  type OpsAutoBranch,
  type OpsCompanyFlag,
  type OpsEnv,
  type OpsOutcome,
  type OpsTicketLine,
} from './types';

/** source.ts 가 만든 접수 한 줄(연락처·주소·증상·처리내용 원문 없음 — detail 은 다듬은 글) */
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
  /** 부록 1 에 쓸 것(보고서를 만들 때만 읽음 — source.detailOf) */
  detail?: { serial: string; symptom: string; act: string; hold: string; how: OpsHow | ''; remote: number | null; visit: number | null; work: number | null; hm: string };
  /** 통합 보고서로 합칠 때만 — 이 접수가 온 지점 열쇠(branches.mergeBranches) */
  branch?: string;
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
  /** 통합 보고서만 — 지점마다(branches.mergeBranches) */
  parts?: BranchPart<OpsTicket>[];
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

/** 상세에 담는 접수 줄 한도 · 자산 목록이 차지할 글자 수. 사본 전체가 DB 칸 검사(auto 글자 수 200,000 — SQL 49)를 넘지 않게 fitAuto 가 한 번 더 줄임 */
const TICKET_LINES_MAX = 400;
const ASSET_CHARS_MAX = 130_000;
const AUTO_CHARS_MAX = 190_000;

function line(s: string, max: number): string {
  return Array.from(String(s ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('').trim();
}

/**
 * 관리 자산 한 대(code = 정리한 자산번호 또는 '#'+works 줄 번호). 앞 달 보고서에서 온 것은 품목·모델을 모를 수 있음('').
 * id(works 줄 번호)·no(자산코드 원문) … 는 한 대씩 담은 사본부터 — 예전 사본에서 온 것엔 없음. copies = 임대리스트에 같은 기기가 여러 줄이라 합친 줄 수
 */
export type OwnedAsset = { code: string; item: string; model: string; id?: string; no?: string; sn?: string; seq?: string; maker?: string; place?: string; state?: string; copies?: number; br?: string };

/** 글자 비교용 — 띄어쓰기·기호·대소문자 무시 */
export function squash(s: string): string {
  return String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * 앞 기간과 지금의 자산번호(겹친 번호도 개수대로)를 견줘 늘어난·줄어든 자산 — 늘어난 수 − 줄어든 수 = 대수 변동.
 * merged = 앞 사본이 두 대로 셌던 같은 기기를 이번에 한 대로 합친 것(예전 사본만 — '회수'로 보지 않고 앞 대수에서 뺌)
 */
export function assetMoveOf(prev: readonly OwnedAsset[], now: readonly OwnedAsset[]): { added: OwnedAsset[]; removed: OwnedAsset[]; merged: OwnedAsset[] } {
  // 둘 다 한 대씩 담은 사본이면 번호 없는 기기('미부착')도 works 줄 번호로 하나씩 견줌
  const each = prev.every((a) => a.id);
  const keyOf = (a: OwnedAsset): string => (each ? assetNoKey(a.no) || `#${a.id}` : a.code);
  const left = new Map<string, OwnedAsset[]>();
  for (const a of prev) {
    const l = left.get(keyOf(a));
    if (l) l.push(a);
    else left.set(keyOf(a), [a]);
  }
  const added = now.filter((a) => !left.get(keyOf(a))?.pop());
  const merged = each ? [] : now.flatMap((a) => left.get(a.code)?.splice(0, (a.copies ?? 1) - 1) ?? []);
  return { added, removed: [...left.values()].flat(), merged };
}

/** 자산번호가 없는 옛 줄의 이름표(앞 기간 사본에서 온 것) — 글자가 같으면 다시 취합해도 같음 */
function hashOf(key: string): string {
  let a = 2166136261;
  let b = 5381;
  for (const ch of key) {
    const c = ch.codePointAt(0)!;
    a = Math.imul(a ^ c, 16777619) >>> 0;
    b = (Math.imul(b, 33) + c) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

const ITEM_ORDER = ['데스크탑', '노트북', '모니터'];
const NO_ITEM = '품목 확인 필요';
/** 자산들 → 한 대에 한 줄(품목 → 자산번호 순). 이름표 = 갈래 글자 + works 줄 번호 — 다시 취합해도 같음. brOf = 통합 보고서의 지점 열쇠 → 몇째(9번째 칸) */
function rowsOf(ch: 'x' | 'y' | 'z', list: readonly OwnedAsset[], brOf?: ReadonlyMap<string, number>): OpsAssetRow[] {
  const rank = (a: OwnedAsset): number => (ITEM_ORDER.includes(a.item) ? ITEM_ORDER.indexOf(a.item) : ITEM_ORDER.length);
  const noOf = (a: OwnedAsset): string => {
    const no = a.no ?? (a.code.startsWith('#') ? '' : a.code);
    return assetNoKey(no) ? line(no, OPS_LINE_CODE_MAX) : '';
  };
  const used = new Map<string, number>();
  return [...list]
    .sort((a, b) => rank(a) - rank(b) || Number(!noOf(a)) - Number(!noOf(b)) || a.code.localeCompare(b.code))
    .map((a): OpsAssetRow => {
      const id = ch + (a.id ?? hashOf(a.code));
      const n = used.get(id) ?? 0;
      used.set(id, n + 1);
      const row: OpsAssetRow = [n ? `${id}d${n}` : id, noOf(a), line(a.item, OPS_LINE_ITEM_MAX) || NO_ITEM, line(a.maker ?? '', OPS_LINE_ITEM_MAX), line(a.model, OPS_LINE_MODEL_MAX), line(a.place ?? '', OPS_LINE_PLACE_MAX), line(a.state ?? '', OPS_LINE_ITEM_MAX), serialOut(a.sn)];
      if (brOf) row.push(a.br !== undefined && brOf.has(a.br) ? String(brOf.get(a.br)) : '');
      return row;
    });
}

/** 같은 기기(자산번호) 두 번 이상 접수 — 많은 순 10대 */
export function repeatsOf(list: readonly { asset: string; label: string; qty: number }[]): OpsAuto['repeats'] {
  const acc = new Map<string, { label: string; count: number }>();
  for (const x of list) {
    if (!x.asset) continue;
    const cur = acc.get(x.asset);
    if (cur) cur.count += x.qty;
    else acc.set(x.asset, { label: x.label, count: x.qty });
  }
  return [...acc.entries()]
    .filter(([, v]) => v.count >= 2)
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([asset, v]) => ({ asset, label: v.label, count: v.count }));
}

/** 사본이 DB 칸 한도보다 크면 화면에만 쓰는 글(held) → 뒤쪽 접수 줄 순으로 뺌(건수는 ticketsMore 로 — 숫자는 안 바뀜). 들여쓴 글자 수는 DB 가 세는 수보다 늘 큼 */
function fitAuto(a: OpsAuto): OpsAuto {
  const over = (x: OpsAuto): boolean => JSON.stringify(x, null, 1).length > AUTO_CHARS_MAX;
  let out = a;
  if (over(out)) out = { ...a, tickets: a.tickets.map(({ held: _held, ...t }) => t) };
  while (out.tickets.length && over(out)) {
    const tickets = out.tickets.slice(0, -20);
    out = { ...out, tickets, ticketsMore: a.counts.received - tickets.length };
  }
  return out;
}

/**
 * 한 업체의 자동 집계 사본. assets = works 로 찾은 관리 자산 수·assetList = 그 자산들(assets.ts), assetsPrev·prevList = 앞 기간 보고서에 저장된 값,
 * env = 고객 환경 파악 점검 사본(env.ts).
 * link = 접수를 이 업체의 임대리스트 줄에 잇는 함수 · linkMiss·dup·held = types.ts OpsAuto.linkMiss·assetDup·assetsHeld.
 * tickets 는 접수일 순(같으면 들어온 순) 앞 400줄 + 나머지 수.
 */
export function buildAuto(input: {
  period: string;
  group: Pick<OpsCompanyGroup, 'key' | 'name' | 'names' | 'flag' | 'tickets'>;
  assets: OpsAssets;
  assetsPrev: OpsAuto['assetsPrev'];
  assetList?: readonly OwnedAsset[] | null;
  prevList?: readonly OwnedAsset[] | null;
  link: (t: { assetNo: string; serial: string; leaseNo: string; model: string }) => { asset: LinkAsset; by: LinkBy } | null;
  linkMiss?: boolean;
  dup?: number;
  held?: OpsAuto['assetsHeld'];
  env: OpsEnv;
  nowIso: string;
  /** 통합 보고서만 — 지점들(branches.autoBranchesOf). 접수의 branch·자산의 br 를 이 순서의 몇째로 담음 */
  branches?: OpsAutoBranch[];
}): OpsAuto {
  const { period, group, assets, assetList, prevList, link, linkMiss = false, dup = 0, held, env, nowIso, branches } = input;
  const brOf = branches?.length ? new Map(branches.map((b, i) => [b.key, i])) : undefined;
  const { from, to } = periodRange(period);
  const list = [...group.tickets].sort((a, b) => a.receiptDate.localeCompare(b.receiptDate) || a.id.localeCompare(b.id));

  const counts = { received: list.length, done: 0, open: 0, cancel: 0, transfer: 0, swap: 0 };
  const areaAcc = new Map(OPS_AREA_KEYS.map((k) => [k, { received: 0, done: 0, open: 0 }]));
  let unclassified = 0;
  const lines: OpsTicketLine[] = [];
  const devices: { asset: string; label: string; qty: number }[] = [];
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
      const d = t.detail;
      const hit = link({ assetNo: t.assetNo, serial: d?.serial ?? '', leaseNo: t.leaseNo, model: t.model });
      const no = assetNoKey(hit?.asset.no) ? line(hit!.asset.no, OPS_LINE_CODE_MAX) : '';
      const typed = assetNoKey(t.assetNo) === assetNoKey(no) ? '' : line(t.assetNo, OPS_LINE_CODE_MAX);
      const maker = line(hit?.asset.maker ?? '', OPS_LINE_ITEM_MAX);
      lines.push({
        id: t.id.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 32),
        asset: assetKey(t.assetNo),
        date: t.receiptDate,
        item: line(hit?.asset.item || t.item, OPS_LINE_ITEM_MAX),
        model: line(hit?.asset.model || t.model, OPS_LINE_MODEL_MAX),
        summary: line(d?.symptom || t.summary || t.title, OPS_LINE_TEXT_MAX),
        outcome: t.outcome,
        result: resultOf(t.outcome, t.result, t.resultKind),
        area,
        ...(hit ? { by: hit.by } : {}),
        ...(no ? { no } : {}),
        ...(typed ? { typed } : {}),
        ...(maker ? { maker } : {}),
        ...(!d?.act ? {} : d.hold ? { hold: d.hold, held: d.act } : { act: d.act }),
        ...(d?.how ? { how: d.how } : {}),
        ...(d?.remote ? { remote: d.remote } : {}),
        ...(d?.visit ? { visit: d.visit } : {}),
        ...(d?.work ? { work: d.work } : {}),
        ...(d?.hm ? { hm: d.hm } : {}),
        ...(brOf && t.branch !== undefined && brOf.has(t.branch) ? { br: brOf.get(t.branch)! } : {}),
      });
    }
    devices.push({ asset: assetKey(t.assetNo), label: line(t.model || t.item, OPS_LINE_MODEL_MAX), qty: 1 });
    const m = t.receiptDate.slice(0, 7);
    const mc = months.get(m) ?? { received: 0, done: 0, open: 0 };
    mc.received += 1;
    if (t.outcome === 'open') mc.open += 1;
    else if (t.outcome === 'done') mc.done += 1;
    months.set(m, mc);
  }

  let byMonth: OpsAuto['byMonth'] = null;
  if (!isMonthPeriod(period)) {
    byMonth = [];
    for (let i = 1; i <= 12; i += 1) {
      const m = `${period}-${String(i).padStart(2, '0')}`;
      const c = months.get(m) ?? { received: 0, done: 0, open: 0 };
      byMonth.push({ month: m, ...c });
    }
  }

  const move = assetList && prevList ? assetMoveOf(prevList, assetList) : null;
  let assetsPrev = input.assetsPrev;
  if (assetsPrev && !assetsPrev.totalOnly && move?.merged.length) {
    const n = (item: string): number => move.merged.filter((x) => x.item === item).length;
    assetsPrev = { ...assetsPrev, total: assetsPrev.total - move.merged.length, desktop: assetsPrev.desktop - n('데스크탑'), laptop: assetsPrev.laptop - n('노트북'), monitor: assetsPrev.monitor - n('모니터') };
  }
  // 신규·회수 먼저 담고 현재 목록은 자리가 남는 만큼(줄마다 들여쓰기 몫 40자) — 못 담은 대수는 assetsMore
  const assetRows: OpsAssetRow[] = [];
  let chars = 0;
  for (const r of [...(move ? [...rowsOf('y', move.added, brOf), ...rowsOf('z', move.removed, brOf)] : []), ...rowsOf('x', assetList ?? [], brOf)]) {
    chars += JSON.stringify(r).length + 40;
    if (chars > ASSET_CHARS_MAX) break;
    assetRows.push(r);
  }
  const assetsMore = (assetList?.length ?? 0) - assetRows.filter((r) => r[0][0] === 'x').length;
  return fitAuto({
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
    assetMove: move ? { added: move.added.length, removed: move.removed.length } : null,
    detail: true,
    assetRows,
    assetSn: true,
    ...(assetsMore ? { assetsMore } : {}),
    ...(dup ? { assetDup: dup } : {}),
    ...(held ? { assetsHeld: held } : {}),
    ...(linkMiss ? { linkMiss: true as const } : {}),
    ...(brOf ? { branches } : {}),
    env,
    tickets: lines,
    ticketsMore: Math.max(0, list.length - lines.length),
    repeats: repeatsOf(devices),
    devices: new Set(devices.map((x) => x.asset).filter(Boolean)).size,
    byMonth,
  });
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
