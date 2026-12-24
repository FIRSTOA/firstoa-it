import Link from 'next/link';
import { Suspense } from 'react';
import OpsReportDetailView from '@/components/opsReport/OpsReportDetailView';
import PageLoading from '@/components/PageLoading';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { kstYmd } from '@/lib/itas/normalize';
import { loadOpsDetail } from '@/lib/opsReport/query';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MENU = 'IT 운영 보고서';
const TITLE = '📑 IT 운영 보고서';

type SP = { c?: string | string[]; p?: string | string[]; edit?: string | string[] };
const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''));

async function Body({ companyKey, period, edit }: { companyKey: string; period: string; edit: boolean }) {
  const d = await loadOpsDetail(companyKey, period);
  if (!d.ok) {
    if (d.code === 'no_table') return <SetupGuide schemaFile="supabase/itas_schema.sql" />;
    return (
      <div className="panel" style={{ padding: 20 }}>
        <p style={{ margin: '0 0 10px', fontWeight: 700 }}>{d.error}</p>
        <Link href={`/ops-report${period ? `?p=${encodeURIComponent(period)}` : ''}`}>← 목록으로</Link>
      </div>
    );
  }
  return (
    <OpsReportDetailView
      companyKey={d.companyKey}
      period={d.period}
      initialReport={d.report}
      initialAuto={d.auto}
      initialLive={d.live}
      initialEnvNewer={d.envNewer}
      initialRenewed={d.renewed}
      group={d.group}
      memberOf={d.memberOf}
      reportsTable={d.reportsTable}
      manualCompany={d.manualCompany}
      activeReg={d.activeReg}
      startEdit={edit}
      today={kstYmd(Date.now())}
    />
  );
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
  const companyKey = first(sp.c).slice(0, 80);
  const period = first(sp.p);
  return (
    <Shell activeMenu={MENU} title={TITLE}>
      <Suspense fallback={<PageLoading />}>
        <Body companyKey={companyKey} period={period} edit={first(sp.edit) === '1'} />
      </Suspense>
    </Shell>
  );
}
