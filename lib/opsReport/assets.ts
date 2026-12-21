import 'server-only';

/**
 * IT 운영 보고서 — 관리 자산 수(works 임대리스트 **읽기만**, 쓰기 0). 기존 고객사 데이터와 잇는 곳 한 곳.
 * 고객사 원본 = works assets(거래처명 name · 거래처 코드 ecount_code · 자산번호 asset_code · 순번 classification_number).
 * ITAS 접수엔 고객사 번호가 없어서 접수에 적힌 자산번호·순번(lease_no)·상호로 works 거래처를 찾음 — 별도 업체 등록 표를 만들지 않음.
 *   ⓪ 업체 열쇠가 works 거래처명 정리 이름(company.ts nameCore)과 같으면 그 이름의 거래처 전부 합침(현장마다 코드가 따로인 업체)
 *   ① 접수 자산번호 = works asset_code · ② 접수 순번 = works classification_number → 그 줄의 거래처
 *   ③ ①② 로 못 찾으면 상호 정리 이름(contracts/nameKey) = works 거래처명 정리 이름(그 이름의 거래처가 하나일 때만)
 *   거래처가 딱 하나면 그 거래처의 **임대 중** 데스크탑·노트북·모니터 대수, 여럿이면 'multi'(미확인), 없으면 'unlinked'(미확인).
 * 자산 목록(부록 2)과 접수 잇기(부록 1)는 **업체명이 맞는 거래처의 줄만**(2026-12-17 "다른 고객사 자산이 섞이지 않도록") — ①②로 찾았는데 거래처명이 업체명과 아예 다르면
 *   대수만 쓰고 목록은 안 내보냄(held 'name'). 같은 기기가 두 줄(번호·S/N 이 다 같음)이면 한 대로 셈.
 * 거래처 열쇠(코드·이름 정리)는 이 파일 밖으로 안 나감(외부AS 업체 없는 지역 gapSource 와 같은 규칙) — 업체 묶기용 거래처명 목록(companies)만 나감. 서버 캐시 없음.
 * works 를 못 읽으면 실패를 그대로(assets state 'error') — 사본(it_rental_list)으로 대신하지 않음.
 */
import { nameKey, vendorCodeKey } from '@/lib/contracts/nameKey';
import { GAP_ITEM_PATTERNS } from '@/lib/externalAs/gapSource';
import { rentalItemToCategory } from '@/lib/rentals/spec';
import { maskPhones } from '@/lib/itas/rules';
import { WorksGapReadError, fetchWorksAssetsForGap, fetchWorksAssetsWhere, isWorksConfigured, type WorksAssetsFilter } from '@/lib/works/client';
import { assetKey, type OpsTicket, type OwnedAsset } from './aggregate';
import { nameCore, PREFIX_MIN, type KnownCompany } from './company';
import { assetLinker, assetNoKey, serialNoKey, type LinkAsset } from './detail';
import type { OpsAssets, OpsAuto } from './types';

const COLS = 'id,name,ecount_code,asset_code,classification_number,item_category,model_name,device_sn,manufacturer,sales_location,rental_status';

type Row = {
  id: number | null;
  name: unknown;
  ecount_code: unknown;
  asset_code: unknown;
  classification_number: unknown;
  item_category: unknown;
  model_name: unknown;
  device_sn: unknown;
  manufacturer: unknown;
  sales_location: unknown;
  rental_status: unknown;
};

function clean(v: unknown, max = 120): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function seqKey(v: unknown): string {
  const s = clean(v, 40).replace(/\s+/g, '');
  return /^[0-9A-Za-z-]{1,30}$/.test(s) ? s.toUpperCase() : '';
}

const IT_ITEMS: readonly string[] = ['데스크탑', '노트북', '모니터'];
/** 현장/지점명 — '-' 처럼 글자가 없는 칸은 '' */
const placeOf = (v: unknown): string => {
  const s = maskPhones(clean(v));
  return /[\p{L}\p{N}]/u.test(s) ? s : '';
};
/** 고객 종이에 보이는 관리 상태 — 임대 중이 아닌 상태('소송' 등 사내 구분)는 글자를 안 내보냄 */
const stateOf = (v: unknown): string => (clean(v).replace(/\s/g, '') === '임대중' ? '임대 중' : '확인 필요');

export type OpsAssetIndex = {
  readAt: string;
  byAsset: Map<string, string>;
  bySeq: Map<string, string>;
  byName: Map<string, Set<string>>;
  /** 업체 열쇠 규칙(company.ts nameCore) 이름 → 거래처 */
  byCore: Map<string, Set<string>>;
  /** 업체 묶기 ②용 거래처명 목록(열쇠 = nameCore, 이름 = 처음 본 거래처명) — company.ts resolveCompanies */
  companies: KnownCompany[];
  /** 거래처 → 임대 중 IT 기기 한 대씩 */
  customers: Map<string, OwnedAsset[]>;
};

/** works 임대 중 IT 기기(데스크탑·노트북·모니터)를 거래처별로 — 한 번 읽어 여러 업체에 씀(초안 만들기) */
export async function loadOpsAssetIndex(): Promise<{ ok: true; index: OpsAssetIndex } | { ok: false; code: string }> {
  const t0 = Date.now();
  if (!isWorksConfigured()) return { ok: false, code: 'works_config' };
  let rows: Row[];
  try {
    rows = await fetchWorksAssetsForGap<Row>(COLS, { itemIlike: GAP_ITEM_PATTERNS, activeOnly: true, pageTimeoutMs: 8_000, totalTimeoutMs: 25_000 });
  } catch (e) {
    const code = e instanceof WorksGapReadError ? e.code : 'internal';
    console.warn(`[ops-report] works ${code} ms=${Date.now() - t0}`);
    return { ok: false, code };
  }
  // 거래처 열쇠 = 코드(있으면) → 같은 이름에 코드가 하나뿐이면 그 코드 → 이름 정리(gapSource 와 같은 방식)
  const codesByName = new Map<string, Set<string>>();
  const prepared: { row: Row; code: string; nk: string; item: string }[] = [];
  for (const row of rows) {
    const item = rentalItemToCategory(clean(row.item_category), clean(row.model_name));
    const code = vendorCodeKey(clean(row.ecount_code, 60));
    const nk = nameKey(clean(row.name));
    prepared.push({ row, code, nk, item });
    if (code && nk) {
      const s = codesByName.get(nk) ?? new Set<string>();
      s.add(code);
      codesByName.set(nk, s);
    }
  }
  const index: OpsAssetIndex = { readAt: new Date().toISOString(), byAsset: new Map(), bySeq: new Map(), byName: new Map(), byCore: new Map(), companies: [], customers: new Map() };
  const coreName = new Map<string, string>();
  for (const { row, code, nk, item } of prepared) {
    let cid = '';
    if (code) cid = `c:${code}`;
    else if (nk) {
      const codes = codesByName.get(nk);
      cid = codes && codes.size === 1 ? `c:${[...codes][0]}` : `n:${nk}`;
    }
    if (!cid) continue;
    // 업체 묶기용 거래처명은 품목과 상관없이(임대 중인 줄이면) — 관리 자산 수는 아래에서 데스크탑·노트북·모니터만
    const name = clean(row.name);
    const core = nameCore(name);
    if (core) {
      if (!coreName.has(core)) coreName.set(core, name);
      const s = index.byCore.get(core) ?? new Set<string>();
      s.add(cid);
      index.byCore.set(core, s);
    }
    if (!IT_ITEMS.includes(item)) continue;
    const no = clean(row.asset_code, 40);
    const ak = assetKey(no);
    const one: OwnedAsset = { code: ak || `#${row.id ?? ''}`, item, model: clean(row.model_name, 60), id: String(row.id ?? ''), no, sn: clean(row.device_sn, 80), seq: clean(row.classification_number, 40), maker: clean(row.manufacturer, 40), place: placeOf(row.sales_location), state: stateOf(row.rental_status) };
    const owned = index.customers.get(cid);
    if (owned) owned.push(one);
    else index.customers.set(cid, [one]);
    if (ak) index.byAsset.set(ak, cid);
    const sk = seqKey(row.classification_number);
    if (sk) index.bySeq.set(sk, cid);
    if (nk) {
      const s = index.byName.get(nk) ?? new Set<string>();
      s.add(cid);
      index.byName.set(nk, s);
    }
  }
  index.companies = [...coreName].map(([key, name]) => ({ key, name }));
  console.log(`[ops-report] works ok rows=${rows.length} customers=${index.customers.size} names=${index.companies.length} ms=${Date.now() - t0}`);
  return { ok: true, index };
}

/** 관리 자산 수 + 그 자산들(못 세거나 업체명이 달라 목록을 안 내보내면 null) · dup = 같은 기기라 합친 줄 수 · cids = 이 업체로 본 거래처(업체명이 맞을 때만) */
export type CompanyAssets = { assets: OpsAssets; list: OwnedAsset[] | null; dup: number; held?: OpsAuto['assetsHeld']; cids: string[] };

/** 두 이름이 서로를 품나(3글자 이상) */
const nameNear = (a: string, b: string): boolean => Math.min(Array.from(a).length, Array.from(b).length) >= PREFIX_MIN && (a.includes(b) || b.includes(a));

function sumOf(index: OpsAssetIndex, ids: Iterable<string>, via: 'asset' | 'lease' | 'name', key: string): CompanyAssets {
  const cids = [...ids];
  const list: OwnedAsset[] = [];
  const seen = new Map<string, OwnedAsset>();
  let dup = 0;
  for (const a of cids.flatMap((id) => index.customers.get(id) ?? [])) {
    const sn = serialNoKey(a.sn);
    const k = `${assetNoKey(a.no)}|${sn}`;
    const same = sn ? seen.get(k) : undefined;
    if (same) {
      same.copies = (same.copies ?? 1) + 1;
      dup += 1;
      continue;
    }
    const one = { ...a };
    if (sn) seen.set(k, one);
    list.push(one);
  }
  const n = (item: string): number => list.filter((a) => a.item === item).length;
  const assets: OpsAssets = { state: 'ok', via, readAt: index.readAt, total: list.length, desktop: n('데스크탑'), laptop: n('노트북'), monitor: n('모니터') };
  // 접수에 적힌 번호로만 찾은 거래처인데 이름이 업체명과 다르면 남의 자산일 수 있음 — 대수는 예전대로, 목록은 안 내보냄
  const sure = via === 'name' || [...index.byCore].some(([core, s]) => nameNear(core, key) && cids.some((c) => s.has(c)));
  return sure ? { assets, list, dup, cids } : { assets, list: null, dup, held: 'name', cids: [] };
}

/** 한 업체(업체 열쇠 + 그 업체 접수들 + 상호 글자들)의 관리 자산 */
export function assetsForCompany(index: OpsAssetIndex, key: string, tickets: readonly OpsTicket[], names: readonly string[]): CompanyAssets {
  const miss = (state: 'multi' | 'unlinked', code: string): CompanyAssets => ({ assets: { state, readAt: index.readAt, code }, list: null, dup: 0, cids: [] });
  // ⓪ 업체 열쇠 = works 거래처명 정리 이름(업체 묶기 ②) → 그 이름의 거래처 **전부** 합침(현장마다 거래처 코드가 따로인 업체가 있음)
  const byKey = index.byCore.get(key);
  if (byKey?.size) return sumOf(index, byKey, 'name', key);
  const strong = new Map<string, number>();
  let via: 'asset' | 'lease' | 'name' = 'asset';
  let byAssetHit = false;
  for (const t of tickets) {
    const ak = assetKey(t.assetNo);
    const a = ak ? index.byAsset.get(ak) : undefined;
    if (a) {
      strong.set(a, (strong.get(a) ?? 0) + 1);
      byAssetHit = true;
      continue;
    }
    const sk = seqKey(t.leaseNo);
    const s = sk ? index.bySeq.get(sk) : undefined;
    if (s) strong.set(s, (strong.get(s) ?? 0) + 1);
  }
  let cid = '';
  if (strong.size === 1) {
    cid = [...strong.keys()][0];
    via = byAssetHit ? 'asset' : 'lease';
  } else if (strong.size > 1) {
    return miss('multi', 'multi_customer');
  } else {
    const found = new Set<string>();
    for (const n of names) {
      const set = index.byName.get(nameKey(n));
      if (set) for (const x of set) found.add(x);
    }
    if (found.size === 1) {
      cid = [...found][0];
      via = 'name';
    } else if (found.size > 1) {
      return miss('multi', 'multi_name');
    }
  }
  if (!cid) return miss('unlinked', 'not_found');
  return sumOf(index, [cid], via, key);
}

export function assetsReadFailed(code: string): CompanyAssets {
  return { assets: { state: 'error', readAt: null, code: code.slice(0, 40) }, list: null, dup: 0, cids: [] };
}

// ───────── 접수 ↔ 임대리스트 줄(부록 1 의 자산번호·장비명) ─────────

/** 접수에 적힌 번호·S/N·순번으로 찾은 임대리스트 줄(모든 품목 · 끝난 임대도) — 업체가 섞여 있으니 linkFor 가 그 업체 줄만 골라 씀 */
export type OpsLinkRows = { core: string; cid: string; asset: LinkAsset }[];

const chunk = <T,>(list: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/** 관리 자산 목록(데스크탑·노트북·모니터 임대 중)에 없는 복합기·소프트웨어·이미 회수한 기기까지 잇기 위해 한 번 더 읽음. 하나라도 못 읽으면 null(빈 것으로 보지 않음) */
export async function loadLinkRows(tickets: readonly OpsTicket[]): Promise<OpsLinkRows | null> {
  if (!isWorksConfigured()) return null;
  const t0 = Date.now();
  const up = (s: string): string => s.normalize('NFKC').toUpperCase().trim();
  const codes = new Set<string>();
  const serials = new Set<string>();
  const seqs = new Set<string>();
  for (const t of tickets) {
    const no = up(t.assetNo);
    if (assetNoKey(no) && /^[A-Z0-9._-]{1,30}$/.test(no)) codes.add(no);
    for (const s of [t.detail?.serial ?? '', t.assetNo].map(serialNoKey)) if (/^[A-Z0-9]{6,60}$/.test(s)) serials.add(`%${s}%`);
    const seq = t.leaseNo.trim();
    if (!assetNoKey(no) && /^\d{1,12}$/.test(seq)) seqs.add(seq);
  }
  const filters: WorksAssetsFilter[] = [
    ...chunk([...codes], 50).map((x) => ({ assetCodesAnyIlike: x })),
    ...chunk([...serials], 50).map((x) => ({ serialsAnyIlike: x })),
    ...chunk([...seqs], 200).map((x) => ({ seqs: x })),
  ];
  const rows: Row[] = [];
  try {
    for (const part of chunk(filters, 6)) for (const r of await Promise.all(part.map((f) => fetchWorksAssetsWhere<Row>(f, COLS, { limit: 1000 })))) rows.push(...r);
  } catch {
    console.warn(`[ops-report] works link failed calls=${filters.length} ms=${Date.now() - t0}`);
    return null;
  }
  console.log(`[ops-report] works link ok calls=${filters.length} rows=${rows.length} ms=${Date.now() - t0}`);
  return rows.map((r) => {
    const code = vendorCodeKey(clean(r.ecount_code, 60));
    const item = clean(r.item_category);
    const model = clean(r.model_name, 60);
    return {
      core: nameCore(clean(r.name)),
      cid: code ? `c:${code}` : '',
      asset: { id: String(r.id ?? ''), no: clean(r.asset_code, 40), sn: clean(r.device_sn, 80), seq: clean(r.classification_number, 40), item: rentalItemToCategory(item, model) || item, maker: clean(r.manufacturer, 40), model, ended: clean(r.rental_status).replace(/\s/g, '') === '임대종료' },
    };
  });
}

/** 적은 자산번호 중 지금 다른 업체가 임대 중인 것 — 임대리스트에 없거나 끝난 임대뿐이면 막지 않음(고객 소유 장비일 수 있음). 못 읽으면 null. 업체 이름은 안 돌려줌 */
export async function codesOfOthers(key: string, codes: readonly string[]): Promise<string[] | null> {
  if (!isWorksConfigured()) return null;
  const want = [...new Set(codes.map((c) => c.normalize('NFKC').toUpperCase().trim()))];
  const ask = want.filter((c) => /^[A-Z0-9._-]{1,30}$/.test(c));
  try {
    const rows = (await Promise.all(chunk(ask, 50).map((x) => fetchWorksAssetsWhere<Row>({ assetCodesAnyIlike: x }, COLS, { limit: 1000 })))).flat().filter((r) => clean(r.rental_status).replace(/\s/g, '') !== '임대종료');
    return want.filter((c) => {
      const hit = rows.filter((r) => assetNoKey(r.asset_code) === assetNoKey(c)).map((r) => nameCore(clean(r.name)));
      return hit.length > 0 && !hit.includes(key);
    });
  } catch {
    return null;
  }
}

/** 한 업체의 접수를 잇는 함수 — 그 업체의 줄만 넣음(업체명이 같거나 업체명으로 찾은 거래처 코드가 같음). 통합 보고서 = 지점 열쇠들 + 지점 자산을 합친 것(branches.combineAssets) */
export function linkFor(key: string | readonly string[], mine: CompanyAssets, rows: OpsLinkRows): ReturnType<typeof assetLinker> {
  const keys = new Set(typeof key === 'string' ? [key] : key);
  const own = (mine.list ?? []).map((a): LinkAsset => ({ id: a.id ?? '', no: a.no ?? '', sn: a.sn ?? '', seq: a.seq ?? '', item: a.item, maker: a.maker ?? '', model: a.model }));
  return assetLinker([...own, ...rows.filter((r) => keys.has(r.core) || (r.cid && mine.cids.includes(r.cid))).map((r) => r.asset)]);
}
