import MigrationPage from '@/components/inventoryMigration/MigrationPage';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
// 시트를 읽는 대조·담기가 몇 초 걸릴 수 있음
export const maxDuration = 60;

export default function Page() {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu="재고 DB 옮기기" title="🗄️ 재고 DB 옮기기">
        <SetupGuide schemaFile="supabase/inventory_schema.sql" />
      </Shell>
    );
  }
  return (
    <Shell activeMenu="재고 DB 옮기기" title="🗄️ 재고 DB 옮기기" note="시트를 읽어 앱 DB 에 담아 두기만 해요 — 재고 화면은 안 바뀌어요">
      <MigrationPage />
    </Shell>
  );
}
