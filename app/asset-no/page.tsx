import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import AssetNoClient from './AssetNoClient';

export const dynamic = 'force-dynamic';

const TITLE = '🔢 자산기번 발번';

export default function Page() {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu="자산기번 발번" title={TITLE}>
        <SetupGuide schemaFile="supabase/asset_no_schema.sql" />
      </Shell>
    );
  }
  return (
    <Shell
      activeMenu="자산기번 발번"
      title={TITLE}
      note="라벨에 붙일 번호를 앱이 줍니다 — 같은 번호가 두 번 안 나가고, 쓰면 안 되는 번호대는 저절로 건너뜁니다"
    >
      <AssetNoClient />
    </Shell>
  );
}
