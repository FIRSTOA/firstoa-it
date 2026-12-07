import { Suspense } from 'react';
import { listStaffNames } from '@/app/actions';
import ItasListView from '@/components/itas/ItasListView';
import PageLoading from '@/components/PageLoading';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { loadItasList } from '@/lib/itas/listQuery';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const MENU = 'ITAS 접수·처리';
const TITLE = '🛠 ITAS 접수·처리';
const NOTE = 'CS 앱 IT 접수와 \'IT AS접수\' 시트를 읽어 와요(읽기만). 처리 기록은 이 앱에만 저장되고, CS 앱·시트에는 [붙일 값]으로 옮겨 주세요.';

async function Body() {
  const [list, names] = await Promise.all([loadItasList({ view: 'all', days: 30, q: '', handler: '' }), listStaffNames()]);
  if (!list.ok && list.code === 'no_table') return <SetupGuide schemaFile="supabase/itas_schema.sql" />;
  return <ItasListView initial={list} staffNames={names} />;
}

export default function Page() {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu={MENU} title={TITLE}>
        <SetupGuide schemaFile="supabase/itas_schema.sql" />
      </Shell>
    );
  }
  return (
    <Shell activeMenu={MENU} title={TITLE} note={NOTE}>
      <Suspense fallback={<PageLoading />}>
        <Body />
      </Suspense>
    </Shell>
  );
}
