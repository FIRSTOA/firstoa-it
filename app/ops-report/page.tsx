import { Suspense } from 'react';
import OpsManageHead from '@/components/opsReport/OpsManageHead';
import OpsReportListView from '@/components/opsReport/OpsReportListView';
import PageLoading from '@/components/PageLoading';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { kstYmd } from '@/lib/itas/normalize';
import { isValidPeriod, periodPresets } from '@/lib/opsReport/period';
import { loadOpsList } from '@/lib/opsReport/query';
import { OPS_SEND_STATUSES, type OpsSendStatus } from '@/lib/opsReport/types';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import '@/components/opsReport/opsReport.css';

export const dynamic = 'force-dynamic';
// [월간 보고서 생성](서버 액션)이 업체 수백 곳을 차례로 저장할 수 있어 넉넉히(액션은 이 화면의 시간 한도를 씀)
export const maxDuration = 60;

const MENU = 'IT 운영 보고서';
const TITLE = '📑 IT 운영 보고서';

type SP = { p?: string | string[]; c?: string | string[]; s?: string | string[] };
const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''));

async function Body({ period, company, send, today }: { period: string; company: string; send: OpsSendStatus | ''; today: string }) {
  const list = await loadOpsList(period);
  if (!list.ok && list.code === 'no_table') return <SetupGuide schemaFile="supabase/itas_schema.sql" />;
  return <OpsReportListView initial={list} initialPeriod={period} initialCompany={company} initialSend={send} today={today} />;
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
  const send = OPS_SEND_STATUSES.find((s) => s === first(sp.s)) ?? '';
  return (
    <Shell activeMenu={MENU} title={TITLE}>
      <Suspense
        fallback={
          <div className="opr-page opr-manage">
            <OpsManageHead />
            <PageLoading />
          </div>
        }
      >
        <Body period={period} company={company} send={send} today={today} />
      </Suspense>
    </Shell>
  );
}
