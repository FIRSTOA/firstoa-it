import 'server-only';

/**
 * 고객 환경 파악 — 기존 데이터에서 읽어 오는 것(**읽기만**, 쓰기 0).
 * - 업체 목록·PC 대수 = works 임대리스트(lib/opsReport/assets.ts 재사용 — IT 운영 보고서와 같은 업체 열쇠·같은 세는 법). 별도 업체 등록 표 없음.
 * - 소프트웨어 계약 = it_contract_clients · it_sw_contracts 의 상품·공급사·이용 형태·수량·날짜·상태만.
 *   키·계정·관리자 주소·비용·메모는 읽지 않음(비밀 칸 표 it_contract_secrets 도 안 읽음).
 */
import { readPages } from '@/lib/contracts/clients';
import { nameKey } from '@/lib/contracts/nameKey';
import { assetsForCompany, loadOpsAssetIndex } from '@/lib/opsReport/assets';
import { nameCore } from '@/lib/opsReport/company';
import { CONTRACT_CLIENTS_TABLE, createAdminClient, SW_CONTRACTS_TABLE } from '@/lib/supabase/server';
import { codeOf, isMissingTable, listSavedCompanies, type SavedCompany } from './store';
import type { CeCompanies, CeCompany, CeContract } from './types';

/** 고를 수 있는 업체 — 임대리스트 거래처 + 저장한 적 있는 업체(직접 적은 업체 포함) */
export async function loadCompanies(): Promise<CeCompanies> {
  const [works, saved] = await Promise.all([
    loadOpsAssetIndex(),
    listSavedCompanies().then(
      (list) => ({ table: 'ok' as const, list }),
      (err: unknown) => {
        if (isMissingTable(err)) return { table: 'no_table' as const, list: [] as SavedCompany[] };
        console.warn('[customer-env] 저장된 업체 읽기 실패', codeOf(err));
        return { table: 'error' as const, list: [] as SavedCompany[] };
      },
    ),
  ]);
  const byKey = new Map<string, CeCompany>();
  if (works.ok) {
    for (const c of works.index.companies) {
      const a = assetsForCompany(works.index, c.key, [], []).assets;
      byKey.set(c.key, { key: c.key, name: c.name, pc: a.state === 'ok' ? a.desktop + a.laptop : null, checked: null, updatedAt: '' });
    }
  }
  for (const s of saved.list) {
    const c = byKey.get(s.key);
    byKey.set(s.key, { key: s.key, name: c?.name || s.name, pc: c?.pc ?? null, checked: s.checked, updatedAt: s.updatedAt });
  }
  const list = [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  return { list, works: works.ok ? 'ok' : 'error', table: saved.table };
}

const LICENSE_LABEL: Record<string, string> = { perpetual: '영구', subscription: '구독', free: '무료' };

/** 이 업체의 소프트웨어 계약(해지 뺌). 계약 표가 없으면 빈 목록 */
export async function loadContracts(companyKey: string, companyName: string): Promise<CeContract[]> {
  const sb = createAdminClient();
  const clients = await readPages<{ id: string; name: string; name_key: string; alias_keys: string[] | null }>((from, to) =>
    sb.from(CONTRACT_CLIENTS_TABLE).select('id, name, name_key, alias_keys').order('id').range(from, to),
  );
  const nk = nameKey(companyName);
  const ids = clients
    .filter((c) => nameCore(c.name) === companyKey || (nk !== '' && (c.name_key === nk || (c.alias_keys ?? []).includes(nk))))
    .map((c) => c.id)
    .slice(0, 50);
  if (!ids.length) return [];
  const { data, error } = await sb
    .from(SW_CONTRACTS_TABLE)
    .select('product, supplier, license_type, quantity, renews_on, ends_on, status')
    .in('client_id', ids)
    .order('product')
    .limit(200);
  if (error) throw error;
  type Row = { product: string; supplier: string; license_type: string; quantity: number | null; renews_on: string | null; ends_on: string | null; status: string };
  return ((data ?? []) as unknown as Row[])
    .filter((r) => r.status !== '해지')
    .map((r) => ({
      product: r.product ?? '',
      supplier: r.supplier ?? '',
      licenseLabel: LICENSE_LABEL[r.license_type] ?? '',
      subscription: r.license_type === 'subscription',
      quantity: typeof r.quantity === 'number' ? r.quantity : null,
      renewsOn: r.renews_on ?? '',
      endsOn: r.ends_on ?? '',
      status: r.status ?? '',
    }));
}
