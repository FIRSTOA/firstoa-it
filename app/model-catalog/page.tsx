import ModelCatalogPage from '@/components/modelCatalog/ModelCatalogPage';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
// 이 화면의 서버 액션은 줄마다 차례로 DB 를 쓰므로 길어질 수 있습니다
// (여러 줄 붙여넣기 50초 벽 · 모델명 통일 45초 벽) — 둘 중 긴 쪽보다 넉넉하게.
export const maxDuration = 60;

export default function Page() {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu="품목항목" title="📐 품목항목">
        <SetupGuide schemaFile="supabase/stock_assets_schema.sql" />
      </Shell>
    );
  }
  return (
    <Shell activeMenu="품목항목" title="📐 품목항목" note="모델 이름으로 인치를 찾아 주는 사전 — 인치를 적고 고칠 수 있어요">
      <ModelCatalogPage />
    </Shell>
  );
}
