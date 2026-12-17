import ModelCatalogPage from '@/components/modelCatalog/ModelCatalogPage';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default function Page() {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu="품목항목" title="📐 품목항목">
        <SetupGuide schemaFile="supabase/stock_assets_schema.sql" />
      </Shell>
    );
  }
  return (
    <Shell activeMenu="품목항목" title="📐 품목항목" note="모델 이름으로 인치를 찾아 주는 사전 — 지금은 보기만 돼요">
      <ModelCatalogPage />
    </Shell>
  );
}
