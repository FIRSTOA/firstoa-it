import { Suspense } from 'react';
import OpsReportListView from '@/components/opsReport/OpsReportListView';
import PageLoading from '@/components/PageLoading';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { kstYmd } from '@/lib/itas/normalize';
import { isValidPeriod, periodPresets } from '@/lib/opsReport/period';
import { loadOpsList } from '@/lib/opsReport/query';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
// [보고서 초안 생성](서버 액션)이 업체 수백 곳을 차례로 저장할 수 있어 넉넉히(액션은 이 화면의 시간 한도를 씀)
export const maxDuration = 60;

const MENU = 'IT 운영 보고서';
const TITLE = '📑 IT 운영 보고서';
const NOTE = 'ITAS 접수·처리 데이터(읽기만)로 업체별 월간·연간 IT 운영 보고서를 만들어요. 담당자가 고친 글은 이 앱에만 저장되고 ITAS 데이터는 바꾸지 않아요.';

type SP = { p?: string | string[]; c?: string | string[] };
const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''));

async function Body({ period, company, today }: { period: string; company: string; today: string }) {
  const list = await loadOpsList(period, company);
  if (!list.ok && list.code === 'no_table') return <SetupGuide schemaFile="supabase/itas_schema.sql" />;
  return <OpsReportListView initial={list} initialPeriod={period} initialCompany={company} today={today} />;
}

export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu={MENU} title={TITLE}>
        <SetupGuide schemaFile="supabase/ops_report_schema.sql" />
      </Shell>
    );
  }
  const sp = await searchParams;
  const today = kstYmd(Date.now());
  const p = first(sp.p);
  const period = isValidPeriod(p) ? p : periodPresets(today).lastMonth;
  const company = first(sp.c).slice(0, 80);
  return (
    <Shell activeMenu={MENU} title={TITLE} note={NOTE}>
      <Suspense fallback={<PageLoading />}>
        <Body period={period} company={company} today={today} />
      </Suspense>
    </Shell>
  );
}
