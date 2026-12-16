import { Suspense } from 'react';
import CustomerEnvView from '@/components/customerEnv/CustomerEnvView';
import PageLoading from '@/components/PageLoading';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { loadCompanies } from '@/lib/customerEnv/sources';
import { kstYmd } from '@/lib/itas/normalize';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MENU = '고객 환경 파악';
const TITLE = '📋 고객 환경 파악';
const NOTE = '확인한 내용과 사진을 남겨 주세요.';

// c = 업체 열쇠, n = 업체 목록에 없는 업체의 이름(IT 운영 보고서에서 넘어올 때·직접 적은 업체)
type SP = { c?: string | string[]; n?: string | string[] };
const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''));

async function Body({ company, name }: { company: string; name: string }) {
  const companies = await loadCompanies();
  return <CustomerEnvView companies={companies} initialCompany={company} initialName={name} today={kstYmd(Date.now())} />;
}

export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu={MENU} title={TITLE}>
        <SetupGuide schemaFile="supabase/customer_env_schema.sql" />
      </Shell>
    );
  }
  const sp = await searchParams;
  return (
    <Shell activeMenu={MENU} title={TITLE} note={NOTE}>
      <Suspense fallback={<PageLoading />}>
        <Body company={first(sp.c).slice(0, 80)} name={first(sp.n).slice(0, 120)} />
      </Suspense>
    </Shell>
  );
}
