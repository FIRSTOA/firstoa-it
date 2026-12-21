/**
 * IT 운영 보고서 — 통합 보고서(순수, 2026-12-21 사용자 작업서 "IT 운영 보고서 통합 계약 업체 기능").
 * 계약은 한 곳인데 ITAS 에는 지점마다 다른 업체명으로 들어와 업체 열쇠(company.ts)가 여럿으로 갈림 → **담당자가 체크한 지점만** 한 보고서로 묶음.
 * - 대표 = 체크한 지점 중 한 곳(사용자 결정 2026-12-21) — 보고서 열쇠는 대표의 업체 열쇠 그대로(지난 보고서·앞 달 자산 비교가 이어짐), 이름만 '대표 계약 업체명'으로.
 * - 이미 따로 등록된 지점은 등록 줄을 안 건드리고, 묶여 있는 동안만 목록·월간 생성에서 통합 보고서가 대신함(사용자 결정 2026-12-21). 지점을 빼면 원래대로.
 * - 업체명이 비슷하다고 저절로 묶지 않음 — 묶음은 등록 표의 branches 칸(SQL 69)에 적힌 열쇠만.
 * - 같은 접수 id 는 한 번만, 같은 자산(works 줄·자산번호)은 한 대만 셈.
 * 업체 묶기(company.resolveCompanies)는 그대로 두고, 그 결과(열쇠별 묶음)를 여기서 한 번 더 합침 — 원본 ITAS·CS·임대리스트는 안 바꿈.
 */
import { companyFlagOf, distinctNames } from './company';
import { assetNoKey } from './detail';
import { OPS_BRANCH_NAME_MAX, OPS_BRANCHES_MAX, type OpsAssets, type OpsAutoBranch, type OpsBranch, type OpsBranchLog } from './types';

/** aggregate.ts 의 묶음·접수·자산과 같은 모양(여기서는 칸 몇 개만 씀 — 순환 import 를 피하려고 구조로만 받음) */
type Ticket = { id: string; outcome: 'open' | 'done' | 'cancel'; branch?: string };
type Group<T extends Ticket> = {
  key: string;
  name: string;
  names: string[];
  flag: '' | 'no_name' | 'unclear';
  link: 'saved' | 'works' | 'text';
  similar: string[];
  tickets: T[];
  received: number;
  done: number;
  open: number;
  cancel: number;
  /** 통합 보고서만 — 지점마다(대표 먼저, 접수 0건 지점도) */
  parts?: BranchPart<T>[];
};
export type BranchPart<T extends Ticket = Ticket> = { key: string; name: string; names: string[]; tickets: T[]; received: number; done: number; open: number; cancel: number };

/** 통합 보고서 하나(등록 줄) — key = 대표 열쇠, name = 대표 계약 업체명 */
export type GroupDef = { key: string; name: string; branches: readonly OpsBranch[] };

const clip = (s: unknown, max: number): string => Array.from(String(s ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('');

/** DB 에서 읽은 branches 칸 → 지점 목록(대표 맨 앞, 열쇠 겹침 없음). 대표만 남았거나 비었으면 [] = 통합 아님 */
export function cleanBranches(raw: unknown, repKey: string, repName: string): OpsBranch[] {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: OpsBranch[] = [];
  for (const v of list) {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const key = clip(o.key, 80);
    if (!key || seen.has(key) || out.length >= OPS_BRANCHES_MAX) continue;
    seen.add(key);
    out.push({ key, name: clip(o.name, OPS_BRANCH_NAME_MAX) || key, at: clip(o.at, 40), by: clip(o.by, 20) });
  }
  if (!out.length) return [];
  const i = out.findIndex((b) => b.key === repKey);
  const rep = i >= 0 ? out.splice(i, 1)[0] : { key: repKey, name: clip(repName, OPS_BRANCH_NAME_MAX) || repKey, at: '', by: '' };
  return out.length ? [rep, ...out] : [];
}

/** DB 의 branch_log 칸 → 기록(꼴이 틀린 줄은 뺌, 최근 것부터 max 줄) */
export function cleanBranchLog(raw: unknown, max = 100): OpsBranchLog[] {
  const acts = new Set<OpsBranchLog['act']>(['make', 'add', 'drop', 'rename', 'title', 'end']);
  const out: OpsBranchLog[] = [];
  for (const v of Array.isArray(raw) ? raw : []) {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const act = o.act as OpsBranchLog['act'];
    if (!acts.has(act)) continue;
    out.push({ at: clip(o.at, 40), by: clip(o.by, 20), act, key: clip(o.key, 80), name: clip(o.name, OPS_BRANCH_NAME_MAX), ...(o.from !== undefined ? { from: clip(o.from, OPS_BRANCH_NAME_MAX) } : {}), ...(o.to !== undefined ? { to: clip(o.to, OPS_BRANCH_NAME_MAX) } : {}) });
  }
  return out.reverse().slice(0, max);
}

/** 등록 업체들 → 통합 보고서 정의(지점이 적힌 줄만 · 사용 중지여도 묶음은 유지 — 중지 = 만들지 않음일 뿐) */
export function groupDefsOf(regs: readonly { key: string; name: string; branches: readonly OpsBranch[] }[]): GroupDef[] {
  return regs.filter((r) => r.branches.length).map((r) => ({ key: r.key, name: r.name, branches: r.branches }));
}

/** 지점 열쇠 → 대표 열쇠(대표 자신도). 한 열쇠가 두 통합에 적혀 있으면 앞에 온 것(등록 표 순서) — 서버가 저장할 때 막지만 혹시 겹쳐도 두 번 세지 않게 */
export function ownersOf(defs: readonly GroupDef[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of defs) {
    if (!d.branches.length) continue;
    if (!out.has(d.key)) out.set(d.key, d.key);
    for (const b of d.branches) if (!out.has(b.key)) out.set(b.key, d.key);
  }
  return out;
}

/** 이 열쇠가 다른 업체의 통합 보고서에 묶인 지점인가(대표면 아님) — 그 통합 보고서 열쇠 */
export function ownerOf(owners: ReadonlyMap<string, string>, key: string): string | null {
  const o = owners.get(key);
  return o && o !== key ? o : null;
}

/** 업체 묶기에 쓰는 '저장된 열쇠'(company.ts ①)에 지점 열쇠도 — 묶은 열쇠가 다음 달에도 같은 열쇠로 잡히게 */
export function branchKnown(defs: readonly GroupDef[]): { key: string; name: string }[] {
  return defs.flatMap((d) => d.branches.map((b) => ({ key: b.key, name: b.name })));
}

/** 지점 구성 도장 — 사본과 지금 등록이 같은가(names = 지점 이름까지). 보통 업체 = '' */
export function branchStamp(list: readonly { key: string; name?: string }[] | null | undefined, names = false): string {
  return (list ?? [])
    .map((b) => (names ? `${b.key}=${b.name ?? ''}` : b.key))
    .sort()
    .join('|');
}

const countOf = <T extends Ticket>(list: readonly T[]) => {
  let done = 0;
  let open = 0;
  let cancel = 0;
  for (const t of list) {
    if (t.outcome === 'open') open += 1;
    else if (t.outcome === 'cancel') cancel += 1;
    else done += 1;
  }
  return { received: list.length, done, open, cancel };
};

/**
 * 업체 묶음(groupByCompany 결과) → 통합 보고서의 지점 묶음을 대표 하나로 합침. 지점 묶음은 목록에서 빠지고 대표 묶음(parts 달림)이 들어감 — 접수가 0건이어도.
 * 접수마다 branch = 온 지점 열쇠. 같은 접수 id 는 처음 본 지점에만.
 */
export function mergeBranches<T extends Ticket, G extends Group<T>>(groups: readonly G[], defs: readonly GroupDef[]): G[] {
  const owners = ownersOf(defs);
  if (!owners.size) return [...groups];
  const byKey = new Map(groups.map((g) => [g.key, g]));
  const out: G[] = groups.filter((g) => !owners.has(g.key));
  const used = new Set<string>();
  for (const d of defs) {
    if (!d.branches.length || used.has(d.key) || owners.get(d.key) !== d.key) continue;
    used.add(d.key);
    const seen = new Set<string>();
    const parts: BranchPart<T>[] = [];
    for (const b of d.branches) {
      if (owners.get(b.key) !== d.key) continue;
      const g = byKey.get(b.key);
      const tickets: T[] = [];
      for (const t of g?.tickets ?? []) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        tickets.push({ ...t, branch: b.key });
      }
      parts.push({ key: b.key, name: b.name || g?.name || b.key, names: g?.names ?? [], tickets, ...countOf(tickets) });
    }
    const tickets = parts.flatMap((p) => p.tickets);
    const base = byKey.get(d.key);
    out.push({
      ...(base ?? ({} as G)),
      key: d.key,
      name: d.name || base?.name || d.key,
      names: distinctNames(parts.flatMap((p) => p.names)),
      flag: companyFlagOf(d.key) === 'no_name' ? 'no_name' : '',
      link: 'saved',
      similar: [],
      tickets,
      ...countOf(tickets),
      parts,
    } as G);
  }
  return out.sort((a, b) => b.received - a.received || a.name.localeCompare(b.name, 'ko'));
}

/** assets.ts CompanyAssets 와 같은 모양(구조로만) */
type Owned = { code: string; item: string; model: string; id?: string; no?: string; sn?: string; br?: string; copies?: number };
type PartAssets<A extends Owned> = { assets: OpsAssets; list: A[] | null; dup: number; held?: 'name'; cids: string[] };

/**
 * 지점마다 찾은 관리 자산 → 통합 보고서 하나. 같은 works 줄(지점 둘이 같은 거래처) · 같은 자산번호는 한 대(먼저 온 지점 것 — br).
 * 지점 하나라도 찾았으면 ok(못 찾은 지점은 per 에 null), 아무 지점도 못 찾았으면 첫 실패를 그대로(읽기 실패 error 가 있으면 그것).
 * 업체명이 달라 목록을 안 내보낸 지점(held)은 대수만 더함(중복을 못 가려 per·화면에 밝힘).
 */
export function combineAssets<A extends Owned>(parts: readonly { key: string; mine: PartAssets<A> }[], readAt: string | null): PartAssets<A> & { per: Map<string, number | null> } {
  const list: A[] = [];
  const ids = new Set<string>();
  const nos = new Set<string>();
  const per = new Map<string, number | null>();
  let dup = 0;
  let heldTotal = { total: 0, desktop: 0, laptop: 0, monitor: 0 };
  let ok = 0;
  let held = 0;
  const cids = new Set<string>();
  for (const { key, mine } of parts) {
    if (mine.assets.state !== 'ok') {
      per.set(key, null);
      continue;
    }
    ok += 1;
    dup += mine.dup;
    mine.cids.forEach((c) => cids.add(c));
    if (!mine.list) {
      held += 1;
      const a = mine.assets;
      heldTotal = { total: heldTotal.total + a.total, desktop: heldTotal.desktop + a.desktop, laptop: heldTotal.laptop + a.laptop, monitor: heldTotal.monitor + a.monitor };
      per.set(key, a.total);
      continue;
    }
    let mineN = 0;
    for (const a of mine.list) {
      const no = assetNoKey(a.no);
      if ((a.id && ids.has(a.id)) || (no && nos.has(no))) {
        dup += 1;
        continue;
      }
      if (a.id) ids.add(a.id);
      if (no) nos.add(no);
      list.push({ ...a, br: key });
      mineN += 1;
    }
    per.set(key, mineN);
  }
  if (!ok) {
    const fail = parts.find((p) => p.mine.assets.state === 'error') ?? parts[0];
    return { ...(fail?.mine ?? { assets: { state: 'unlinked', readAt, code: 'no_branches' }, list: null, dup: 0, cids: [] }), per };
  }
  const n = (item: string): number => list.filter((a) => a.item === item).length;
  const assets: OpsAssets = { state: 'ok', via: 'name', readAt, total: list.length + heldTotal.total, desktop: n('데스크탑') + heldTotal.desktop, laptop: n('노트북') + heldTotal.laptop, monitor: n('모니터') + heldTotal.monitor };
  // 모든 지점이 목록을 안 내보냈으면 목록 없음(held) — 일부만이면 내보낸 지점 것만 목록에
  return held === ok ? { assets, list: null, dup, held: 'name', cids: [], per } : { assets, list, dup, cids: [...cids], per };
}

/** 사본에 담는 지점 숫자 — 대표 먼저(등록 순서) */
export function autoBranchesOf(parts: readonly BranchPart[], per: ReadonlyMap<string, number | null>): OpsAutoBranch[] {
  return parts.map((p) => ({ key: p.key, name: clip(p.name, OPS_BRANCH_NAME_MAX), received: p.received, done: p.done, open: p.open, cancel: p.cancel, assets: per.get(p.key) ?? null }));
}

/** 부록의 지점별 표 한 줄 — 보정을 반영한 줄(lines)에서 셈. br 없는 줄(손으로 더한 이력) = '지점 미지정' */
export type BranchRow = { name: string; received: number; done: number; open: number; assets: number | null };
export function branchRows(
  branches: readonly OpsAutoBranch[],
  tickets: readonly { br?: number; qty: number; outcome?: 'open' | 'done' | 'cancel' }[],
  assets: readonly { br?: number; qty: number; out: boolean }[],
  whole: boolean,
): BranchRow[] {
  const rows: BranchRow[] = branches.map((b) => ({ name: b.name, received: 0, done: 0, open: 0, assets: null }));
  const none: BranchRow = { name: '지점 미지정', received: 0, done: 0, open: 0, assets: null };
  const at = (br: number | undefined): BranchRow => (br !== undefined && rows[br] ? rows[br] : none);
  if (whole) {
    for (const t of tickets) {
      const r = at(t.br);
      r.received += t.qty;
      if (t.outcome === 'open') r.open += t.qty;
      else if (t.outcome !== 'cancel') r.done += t.qty;
    }
  } else branches.forEach((b, i) => Object.assign(rows[i], { received: b.received, done: b.done, open: b.open }));
  const listed = new Set<BranchRow>();
  for (const a of assets) {
    const r = at(a.br);
    listed.add(r);
    if (!a.out) r.assets = (r.assets ?? 0) + a.qty;
  }
  // 목록에 줄이 하나도 없는 지점 — 사본의 숫자(목록을 안 내보냈거나 0대 · 못 셈이면 null = '확인 필요')
  branches.forEach((b, i) => {
    if (!listed.has(rows[i])) rows[i].assets = b.assets;
    else rows[i].assets ??= 0;
  });
  return none.received || none.assets ? [...rows, none] : rows;
}
