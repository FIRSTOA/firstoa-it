'use server';

/**
 * 고객 환경 파악 화면 액션 — 얇은 감싸기. async 함수만 export('use server').
 * 쓰는 곳 = 우리 표(it_customer_env·it_customer_env_history)와 비공개 사진 저장소뿐 — works·소프트웨어 계약·ITAS·시트·카톡에 안 씀. revalidatePath 안 부름.
 * 이름 = 그룹웨어 로그인 이름 → 없으면 화면이 보낸 "쓰는 분 이름"(20자). 저장은 이름이 있어야 함.
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부 · /customer-env · /api/customer-env/photo(업체명·점검 내용·현장 사진이 나감).
 */
import { requireUser } from '@/lib/auth/session';
import { cleanPerson, isCompanyKey } from '@/lib/customerEnv/rules';
import { loadContracts } from '@/lib/customerEnv/sources';
import { codeOf, isMissingTable, readCompany, readHistory, saveArea } from '@/lib/customerEnv/store';
import { isCeArea, type CeHistoryResult, type CeLoadResult, type CeSaveResult } from '@/lib/customerEnv/types';
import { isSupabaseConfigured } from '@/lib/supabase/server';

const NO_TABLE = '점검 표가 아직 없어요 — 순서표 52번 SQL 먼저 실행해 주세요';
const BAD_COMPANY = '업체를 다시 골라 주세요';

/** 업체 열쇠(꼴 확인) + 보이는 이름 */
function companyOf(input: { companyKey?: unknown; companyName?: unknown } | null | undefined): { key: string; name: string } | null {
  const key = input?.companyKey;
  if (!isCompanyKey(key)) return null;
  const name = typeof input?.companyName === 'string' ? Array.from(input.companyName.replace(/\s+/g, ' ').trim()).slice(0, 120).join('') : '';
  return { key, name: name || key };
}

export async function getCustomerEnv(input: { companyKey: string; companyName: string }): Promise<CeLoadResult> {
  await requireUser();
  const c = companyOf(input);
  if (!c) return { ok: false, error: BAD_COMPANY };
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase 설정이 없어요' };
  const [areas, contracts] = await Promise.allSettled([readCompany(c.key), loadContracts(c.key, c.name)]);
  if (areas.status === 'rejected' && !isMissingTable(areas.reason)) {
    console.warn('[customer-env] 읽기 실패', codeOf(areas.reason));
    return { ok: false, error: '저장된 점검 내용을 못 읽었어요 — 잠시 뒤 다시 골라 주세요' };
  }
  if (contracts.status === 'rejected') console.warn('[customer-env] 소프트웨어 계약 읽기 실패', codeOf(contracts.reason));
  return {
    ok: true,
    table: areas.status === 'fulfilled' ? 'ok' : 'no_table',
    areas: areas.status === 'fulfilled' ? areas.value : [],
    contracts: contracts.status === 'fulfilled' ? contracts.value : [],
    contractsState: contracts.status === 'rejected' ? 'error' : contracts.value.length ? 'ok' : 'none',
  };
}

/** 영역 하나 저장(점검 답·확인 내용·장비·사진 목록·상태) */
export async function saveCustomerEnvArea(input: { companyKey: string; companyName: string; area: string; rev: number; data: unknown; by?: string }): Promise<CeSaveResult> {
  const user = await requireUser();
  const by = cleanPerson(user?.name || '') || cleanPerson(input?.by);
  if (!by) return { ok: false, code: 'no_name', error: '쓰는 분 이름을 적어 주세요(누가 고쳤는지 남겨요)' };
  const c = companyOf(input);
  if (!c) return { ok: false, code: 'invalid', error: BAD_COMPANY };
  const rev = typeof input?.rev === 'number' && Number.isInteger(input.rev) && input.rev >= 0 ? input.rev : -1;
  if (!isCeArea(input?.area) || rev < 0) return { ok: false, code: 'invalid', error: '화면을 새로 고쳐 주세요' };
  if (!isSupabaseConfigured()) return { ok: false, code: 'error', error: 'Supabase 설정이 없어요' };
  try {
    return await saveArea({ companyKey: c.key, companyName: c.name, area: input.area, rev, raw: input.data, by });
  } catch (err) {
    if (isMissingTable(err)) return { ok: false, code: 'no_table', error: NO_TABLE };
    console.warn('[customer-env] 저장 실패', codeOf(err));
    return { ok: false, code: 'error', error: '저장하지 못했어요 — 적은 내용은 화면에 그대로 있어요. 잠시 뒤 다시 저장해 주세요' };
  }
}

export async function getCustomerEnvHistory(input: { companyKey: string; area: string }): Promise<CeHistoryResult> {
  await requireUser();
  const c = companyOf(input);
  if (!c || !isCeArea(input?.area)) return { ok: false, error: BAD_COMPANY };
  try {
    return { ok: true, items: await readHistory(c.key, input.area) };
  } catch (err) {
    if (isMissingTable(err)) return { ok: false, error: NO_TABLE };
    console.warn('[customer-env] 이력 읽기 실패', codeOf(err));
    return { ok: false, error: '수정 이력을 못 읽었어요 — 잠시 뒤 다시 열어 주세요' };
  }
}
