import { Suspense } from 'react';
import ContractsPage from '@/components/contracts/ContractsPage';
import PageLoading from '@/components/PageLoading';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import type { ContractTab } from '@/lib/contracts/types';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { getContractsOverview } from './actions';

// 거래처 목록은 화면을 열 때마다 firstoa-works 에서 새로 읽음(보관 안 함)
export const dynamic = 'force-dynamic';

/** 틀(탭·제목)은 먼저, works 를 읽는 목록은 도착하면 채움(2026-12-15 비밀번호 잠금 없앰 — 바로 읽음) */
async function ContractsBody({ tab }: { tab: ContractTab }) {
  const overview = await getContractsOverview(tab);
  return (
    <ContractsPage
      initialTab={tab}
      overview={overview.ok ? overview.overview : null}
      overviewError={!overview.ok ? overview.error : null}
    />
  );
}

/** 계약관리 메뉴 아래 두 화면 — 왼쪽 메뉴에서 따로 고름(주소 ?tab=sw / ?tab=pcm) */
const TAB_SHELL = {
  sw: { menu: '소프트웨어 계약', title: '💿 소프트웨어 계약', note: '거래처별 소프트웨어 라이선스·좌석 — 거래처 목록은 firstoa-works에서 바로 읽어요' },
  pcm: { menu: 'PC 유지보수', title: '🛠️ PC 유지보수', note: 'PC 유지보수 거래처 — firstoa-works 임대리스트(품목 PC유지보수)에서 바로 읽어요' },
} as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const tab: ContractTab = sp.tab === 'pcm' ? 'pcm' : 'sw';
  const shell = TAB_SHELL[tab];
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu={shell.menu} title={shell.title}>
        <SetupGuide schemaFile="supabase/contracts_schema.sql" />
      </Shell>
    );
  }
  return (
    <Shell activeMenu={shell.menu} title={shell.title} note={shell.note}>
      <Suspense key={tab} fallback={<PageLoading />}>
        <ContractsBody tab={tab} />
      </Suspense>
    </Shell>
  );
}
