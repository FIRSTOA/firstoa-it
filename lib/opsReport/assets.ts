import 'server-only';

/**
 * IT 운영 보고서 — 관리 자산 수(works 임대리스트 **읽기만**, 쓰기 0). 기존 고객사 데이터와 잇는 곳 한 곳.
 * 고객사 원본 = works assets(거래처명 name · 거래처 코드 ecount_code · 자산번호 asset_code · 순번 classification_number).
 * ITAS 접수엔 고객사 번호가 없어서 접수에 적힌 자산번호·순번(lease_no)·상호로 works 거래처를 찾음 — 별도 업체 등록 표를 만들지 않음.
 *   ⓪ 업체 열쇠가 works 거래처명 정리 이름(company.ts nameCore)과 같으면 그 이름의 거래처 전부 합침(현장마다 코드가 따로인 업체)
 *   ① 접수 자산번호 = works asset_code · ② 접수 순번 = works classification_number → 그 줄의 거래처
 *   ③ ①② 로 못 찾으면 상호 정리 이름(contracts/nameKey) = works 거래처명 정리 이름(그 이름의 거래처가 하나일 때만)
 *   거래처가 딱 하나면 그 거래처의 **임대 중** 데스크탑·노트북·모니터 대수, 여럿이면 'multi'(미확인), 없으면 'unlinked'(미확인).
 * 거래처 열쇠(코드·이름 정리)는 이 파일 밖으로 안 나감(외부AS 업체 없는 지역 gapSource 와 같은 규칙) — 업체 묶기용 거래처명 목록(companies)만 나감. 서버 캐시 없음.
 * works 를 못 읽으면 실패를 그대로(assets state 'error') — 사본(it_rental_list)으로 대신하지 않음.
 */
import { nameKey, vendorCodeKey } from '@/lib/contracts/nameKey';
import { GAP_ITEM_PATTERNS } from '@/lib/externalAs/gapSource';
import { rentalItemToCategory } from '@/lib/rentals/spec';
import { WorksGapReadError, fetchWorksAssetsForGap, isWorksConfigured } from '@/lib/works/client';
import { assetKey, type OpsTicket, type OwnedAsset } from './aggregate';
import { nameCore, type KnownCompany } from './company';
import type { OpsAssets } from './types';

const COLS = 'id,name,ecount_code,asset_code,classification_number,item_category,model_name';

type Row = {
  id: number | null;
  name: unknown;
  ecount_code: unknown;
  asset_code: unknown;
  classification_number: unknown;
  item_category: unknown;
  model_name: unknown;
};

function clean(v: unknown, max = 120): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function seqKey(v: unknown): string {
  const s = clean(v, 40).replace(/\s+/g, '');
  return /^[0-9A-Za-z-]{1,30}$/.test(s) ? s.toUpperCase() : '';
}

type Cat = 'desktop' | 'laptop' | 'monitor';
const CAT_LABEL: Record<Cat, string> = { desktop: '데스크탑', laptop: '노트북', monitor: '모니터' };
/** list = 자산 한 대씩(자산번호는 정리한 것, 없으면 '#' + works 줄 번호) — 품목·모델별 내역과 앞 기간 보고서와 견주는 용도 */
type Counts = Record<Cat, number> & { list: OwnedAsset[] };

export type OpsAssetIndex = {
  readAt: string;
  byAsset: Map<string, string>;
  bySeq: Map<string, string>;
  byName: Map<string, Set<string>>;
  /** 업체 열쇠 규칙(company.ts nameCore) 이름 → 거래처 */
  byCore: Map<string, Set<string>>;
  /** 업체 묶기 ②용 거래처명 목록(열쇠 = nameCore, 이름 = 처음 본 거래처명) — company.ts resolveCompanies */
  companies: KnownCompany[];
  customers: Map<string, Counts>;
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
  const prepared: { row: Row; code: string; nk: string; cat: Cat | null }[] = [];
  for (const row of rows) {
    const c = rentalItemToCategory(clean(row.item_category), clean(row.model_name));
    const cat: Cat | null = c === '데스크탑' ? 'desktop' : c === '노트북' ? 'laptop' : c === '모니터' ? 'monitor' : null;
    const code = vendorCodeKey(clean(row.ecount_code, 60));
    const nk = nameKey(clean(row.name));
    prepared.push({ row, code, nk, cat });
    if (code && nk) {
      const s = codesByName.get(nk) ?? new Set<string>();
      s.add(code);
      codesByName.set(nk, s);
    }
  }
  const index: OpsAssetIndex = { readAt: new Date().toISOString(), byAsset: new Map(), bySeq: new Map(), byName: new Map(), byCore: new Map(), companies: [], customers: new Map() };
  const coreName = new Map<string, string>();
  for (const { row, code, nk, cat } of prepared) {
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
    if (!cat) continue;
    const counts = index.customers.get(cid) ?? { desktop: 0, laptop: 0, monitor: 0, list: [] };
    counts[cat] += 1;
    const ak = assetKey(clean(row.asset_code, 40));
    counts.list.push({ code: ak || `#${row.id ?? ''}`, item: CAT_LABEL[cat], model: clean(row.model_name, 60) });
    index.customers.set(cid, counts);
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

/** 관리 자산 수 + 그 자산들(자산번호 순 — 못 세면 null) */
export type CompanyAssets = { assets: OpsAssets; list: OwnedAsset[] | null };

function sumOf(index: OpsAssetIndex, cids: Iterable<string>, via: 'asset' | 'lease' | 'name'): CompanyAssets {
  const c = { desktop: 0, laptop: 0, monitor: 0 };
  const list: OwnedAsset[] = [];
  for (const id of cids) {
    const x = index.customers.get(id);
    if (!x) continue;
    c.desktop += x.desktop;
    c.laptop += x.laptop;
    c.monitor += x.monitor;
    for (const k of x.list) list.push(k);
  }
  return { assets: { state: 'ok', via, readAt: index.readAt, total: c.desktop + c.laptop + c.monitor, ...c }, list: list.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)) };
}

/** 한 업체(업체 열쇠 + 그 업체 접수들 + 상호 글자들)의 관리 자산 */
export function assetsForCompany(index: OpsAssetIndex, key: string, tickets: readonly OpsTicket[], names: readonly string[]): CompanyAssets {
  const miss = (state: 'multi' | 'unlinked', code: string): CompanyAssets => ({ assets: { state, readAt: index.readAt, code }, list: null });
  // ⓪ 업체 열쇠 = works 거래처명 정리 이름(업체 묶기 ②) → 그 이름의 거래처 **전부** 합침(현장마다 거래처 코드가 따로인 업체가 있음)
  const byKey = index.byCore.get(key);
  if (byKey?.size) return sumOf(index, byKey, 'name');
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
  return sumOf(index, [cid], via);
}

export function assetsReadFailed(code: string): CompanyAssets {
  return { assets: { state: 'error', readAt: null, code: code.slice(0, 40) }, list: null };
}
