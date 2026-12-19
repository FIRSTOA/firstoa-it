import { Suspense } from 'react';
import PageLoading from '@/components/PageLoading';
import SalesConfirmListPage from '@/components/salesConfirms/SalesConfirmListPage';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { loadSalesConfirmList } from '@/lib/salesConfirms/listQuery';
import { getConfirmSpreadsheetUrl } from '@/lib/spreadsheetLink';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
// 영업 확인서 목록 읽기 + 출고 준비 연결 계산이 같이 돌아서 넉넉하게(예전 방식 화면을 없애기 전 값 그대로).
export const maxDuration = 60;

const MENU = '확인서/출고및반출준비';
const TITLE = '📋 확인서/출고및반출준비';

/**
 * 영업 웹앱에서 가져온 확인서 목록(설계 docs/tasks/2026-11-26-sales-confirm-import.md).
 * 예전 방식(?view=legacy — 시트 기재·간단 등록·정식 납품확인서)은 2026-12-15 에 없앴어요.
 * 옛 주소 ?view=legacy 로 와도 그냥 이 목록이 열립니다.
 */
const NOTE = '영업 웹앱에서 저장한 IT 확인서를 몇 분마다 가져와요. 영업 값은 읽기만 하고, IT가 적은 값은 이 앱에만 남아요.';

async function SalesBody() {
  const result = await loadSalesConfirmList();
  if (!result.ok && result.missingTable) {
    return <SetupGuide schemaFile="supabase/sales_confirms_schema.sql" />;
  }
  return <SalesConfirmListPage initial={result} confirmSheetUrl={getConfirmSpreadsheetUrl()} />;
}

export default async function Page() {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu={MENU} title={TITLE}>
        <SetupGuide schemaFile="supabase/sales_confirms_schema.sql" />
      </Shell>
    );
  }

  return (
    <Shell activeMenu={MENU} title={TITLE} note={NOTE}>
      <Suspense fallback={<PageLoading />}>
        <SalesBody />
      </Suspense>
    </Shell>
  );
}
